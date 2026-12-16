"""AWS integration service (multi-account/environment, ECS, Lambda, CodePipeline, CloudFront, CloudWatch Logs)."""

from datetime import datetime, timedelta, timezone
import os
import uuid

import boto3
from botocore.exceptions import BotoCoreError, ClientError, NoCredentialsError, ProfileNotFound

from app.models import (
    AwsAccountCreateRequest,
    AwsAccountInfo,
    AwsCloudFrontInfo,
    AwsCodePipelineInfo,
    AwsCodePipelineStage,
    AwsEcsServiceInfo,
    AwsLambdaInfo,
    AwsLogEventInfo,
    AwsLogGroupInfo,
    AwsSsoPollResponse,
    AwsSsoRoleOption,
    AwsSsoSelectRequest,
    AwsSsoStartResponse,
    AwsStatusResponse,
)
from app.services import cache_db

AWS_ACCOUNTS_SETTING_KEY = "aws_accounts"


class AwsServiceError(RuntimeError):
    """Raised when an AWS API call or credential lookup fails."""


def _mask_key(val: str) -> str:
    if not val:
        return ""
    if len(val) <= 8:
        return "*" * len(val)
    return f"{val[:4]}...{val[-4:]}"


def _load_raw() -> dict:
    saved = cache_db.get_setting(AWS_ACCOUNTS_SETTING_KEY)
    if saved and isinstance(saved[0], dict):
        data = saved[0]
        return {
            "active_account_id": str(data.get("active_account_id") or "env"),
            "accounts": list(data.get("accounts") or []),
        }
    return {"active_account_id": "env", "accounts": []}


def _save_raw(data: dict) -> str:
    return cache_db.save_setting(AWS_ACCOUNTS_SETTING_KEY, data)


def _get_active_entry() -> dict | None:
    data = _load_raw()
    active_id = data["active_account_id"]
    if active_id and active_id != "env":
        for acc in data["accounts"]:
            if acc.get("id") == active_id:
                return acc
    return None


def _build_session(account_id: str | None = None) -> tuple[boto3.Session, dict]:
    """Build a boto3 Session for the requested or active AWS account."""
    data = _load_raw()
    target_acc = None
    if account_id and account_id != "env":
        target_acc = next((a for a in data["accounts"] if a.get("id") == account_id), None)
        if target_acc is None:
            raise AwsServiceError("Cuenta AWS no encontrada.")
    elif account_id is None:
        target_acc = _get_active_entry()

    if target_acc:
        region = str(target_acc.get("region") or "us-east-1")
        if target_acc.get("auth_type") == "profile":
            profile_name = str(target_acc.get("profile_name") or "default")
            try:
                return boto3.Session(profile_name=profile_name, region_name=region), target_acc
            except ProfileNotFound as exc:
                raise AwsServiceError(f"Perfil AWS '{profile_name}' no encontrado en ~/.aws.") from exc
        return (
            boto3.Session(
                aws_access_key_id=str(target_acc.get("access_key_id") or ""),
                aws_secret_access_key=str(target_acc.get("secret_access_key") or ""),
                aws_session_token=str(target_acc.get("session_token") or "") or None,
                region_name=region,
            ),
            target_acc,
        )

    env_region = os.environ.get("AWS_DEFAULT_REGION") or os.environ.get("AWS_REGION") or "us-east-1"
    return boto3.Session(region_name=env_region), {
        "id": "env",
        "label": "Entorno / ~/.aws default",
        "environment": "DEFAULT",
        "region": env_region,
        "auth_type": "env",
    }


def list_accounts() -> list[AwsAccountInfo]:
    data = _load_raw()
    active_id = data["active_account_id"]
    env_key = os.environ.get("AWS_ACCESS_KEY_ID", "").strip()
    env_region = os.environ.get("AWS_DEFAULT_REGION") or os.environ.get("AWS_REGION") or "us-east-1"

    result: list[AwsAccountInfo] = [
        AwsAccountInfo(
            id="env",
            label="Entorno / ~/.aws default",
            environment="DEFAULT",
            region=env_region,
            auth_type="env",
            access_key_masked=_mask_key(env_key),
            is_active=(active_id == "env" or not any(a.get("id") == active_id for a in data["accounts"])),
        )
    ]

    for acc in data["accounts"]:
        result.append(
            AwsAccountInfo(
                id=str(acc.get("id", "")),
                label=str(acc.get("label", "AWS")),
                environment=str(acc.get("environment", "DEV")),
                region=str(acc.get("region", "us-east-1")),
                auth_type="profile" if acc.get("auth_type") == "profile" else "keys",
                profile_name=str(acc.get("profile_name", "")),
                access_key_masked=_mask_key(str(acc.get("access_key_id", ""))),
                account_id=str(acc.get("account_id", "")),
                arn=str(acc.get("arn", "")),
                is_active=(acc.get("id") == active_id),
            )
        )
    return result


def add_account(req: AwsAccountCreateRequest) -> AwsAccountInfo:
    region = (req.region or "us-east-1").strip()
    if req.auth_type == "profile":
        if not req.profile_name.strip():
            raise AwsServiceError("El nombre del perfil (~/.aws) es obligatorio.")
        session = boto3.Session(profile_name=req.profile_name.strip(), region_name=region)
    else:
        if not req.access_key_id.strip() or not req.secret_access_key.strip():
            raise AwsServiceError("Access Key ID y Secret Access Key son obligatorios.")
        session = boto3.Session(
            aws_access_key_id=req.access_key_id.strip(),
            aws_secret_access_key=req.secret_access_key.strip(),
            aws_session_token=req.session_token.strip() or None,
            region_name=region,
        )

    try:
        ident = session.client("sts").get_caller_identity()
    except (NoCredentialsError, ProfileNotFound, ClientError, BotoCoreError) as exc:
        raise AwsServiceError(f"Error validando credenciales AWS: {exc}") from exc

    account_id_num = str(ident.get("Account", ""))
    arn = str(ident.get("Arn", ""))
    entry_id = uuid.uuid4().hex[:12]
    label = req.label.strip() or f"AWS {req.environment} ({account_id_num})"

    data = _load_raw()
    data["accounts"].append(
        {
            "id": entry_id,
            "label": label,
            "environment": (req.environment or "DEV").strip().upper(),
            "region": region,
            "auth_type": req.auth_type,
            "profile_name": req.profile_name.strip(),
            "access_key_id": req.access_key_id.strip(),
            "secret_access_key": req.secret_access_key.strip(),
            "session_token": req.session_token.strip(),
            "account_id": account_id_num,
            "arn": arn,
        }
    )
    if req.activate:
        data["active_account_id"] = entry_id
    _save_raw(data)

    return AwsAccountInfo(
        id=entry_id,
        label=label,
        environment=(req.environment or "DEV").strip().upper(),
        region=region,
        auth_type=req.auth_type,
        profile_name=req.profile_name.strip(),
        access_key_masked=_mask_key(req.access_key_id.strip()),
        account_id=account_id_num,
        arn=arn,
        is_active=bool(req.activate),
    )


def activate_account(account_id: str) -> AwsStatusResponse:
    data = _load_raw()
    if account_id != "env" and not any(a.get("id") == account_id for a in data["accounts"]):
        raise AwsServiceError("Cuenta AWS no encontrada.")
    data["active_account_id"] = account_id
    _save_raw(data)
    return get_status(account_id)


def delete_account(account_id: str) -> None:
    if account_id == "env":
        raise AwsServiceError("No se puede eliminar el perfil de entorno.")
    data = _load_raw()
    before = len(data["accounts"])
    data["accounts"] = [a for a in data["accounts"] if a.get("id") != account_id]
    if len(data["accounts"]) == before:
        raise AwsServiceError("Cuenta AWS no encontrada.")
    if data["active_account_id"] == account_id:
        data["active_account_id"] = "env"
    _save_raw(data)


def update_account_region(account_id: str, region: str) -> AwsStatusResponse:
    """Update the working AWS region for an account (or set default for env)."""
    clean_region = region.strip()
    if not clean_region:
        raise AwsServiceError("La región es obligatoria.")
    data = _load_raw()
    if account_id == "env":
        os.environ["AWS_DEFAULT_REGION"] = clean_region
    else:
        found = False
        for acc in data["accounts"]:
            if acc.get("id") == account_id:
                acc["region"] = clean_region
                found = True
                break
        if not found:
            raise AwsServiceError("Cuenta AWS no encontrada.")
        _save_raw(data)
    return get_status(account_id)


def start_sso_device_auth(start_url: str, sso_region: str = "us-east-1") -> AwsSsoStartResponse:
    """Start AWS IAM Identity Center (SSO) OIDC device authorization."""
    clean_url = start_url.strip().split("#")[0].rstrip("/")
    if not clean_url.startswith("https://"):
        raise AwsServiceError("La URL de inicio SSO debe comenzar con https://")
    clean_region = (sso_region or "us-east-1").strip()

    try:
        oidc = boto3.client("sso-oidc", region_name=clean_region)
        reg = oidc.register_client(
            clientName="devops-hub",
            clientType="public",
        )
        auth = oidc.start_device_authorization(
            clientId=reg["clientId"],
            clientSecret=reg["clientSecret"],
            startUrl=clean_url,
        )
    except (ClientError, BotoCoreError) as exc:
        raise AwsServiceError(f"Error iniciando SSO en {clean_region}: {exc}") from exc

    session_id = uuid.uuid4().hex[:16]
    cache_db.save_cached_json(
        f"aws_sso_session:{session_id}",
        {
            "start_url": clean_url,
            "sso_region": clean_region,
            "client_id": reg["clientId"],
            "client_secret": reg["clientSecret"],
            "device_code": auth["deviceCode"],
            "access_token": "",
        },
    )
    return AwsSsoStartResponse(
        session_id=session_id,
        user_code=str(auth.get("userCode", "")),
        verification_uri=str(auth.get("verificationUri", "")),
        verification_uri_complete=str(auth.get("verificationUriComplete", "")),
        expires_in=int(auth.get("expiresIn", 600)),
        interval=int(auth.get("interval", 5)),
    )


def poll_sso_token_and_accounts(session_id: str) -> AwsSsoPollResponse:
    """Poll SSO OIDC token; once authorized, list all accessible AWS accounts and roles."""
    cached = cache_db.get_cached_json(f"aws_sso_session:{session_id}")
    sess = cached[0] if cached and isinstance(cached[0], dict) else None
    if not sess:
        return AwsSsoPollResponse(authorized=False, pending=False, error="Sesión SSO expirada o no encontrada.")

    oidc = boto3.client("sso-oidc", region_name=sess["sso_region"])
    access_token = str(sess.get("access_token") or "")
    if not access_token:
        try:
            tok = oidc.create_token(
                clientId=sess["client_id"],
                clientSecret=sess["client_secret"],
                grantType="urn:ietf:params:oauth:grant-type:device_code",
                deviceCode=sess["device_code"],
            )
            access_token = str(tok.get("accessToken", ""))
            sess["access_token"] = access_token
            cache_db.save_cached_json(f"aws_sso_session:{session_id}", sess)
        except ClientError as exc:
            code = exc.response.get("Error", {}).get("Code", "")
            if code in ("AuthorizationPendingException", "SlowDownException"):
                return AwsSsoPollResponse(authorized=False, pending=True)
            return AwsSsoPollResponse(authorized=False, pending=False, error=f"Error SSO: {exc}")
        except BotoCoreError as exc:
            return AwsSsoPollResponse(authorized=False, pending=False, error=str(exc))

    # Authorized! List accounts and roles
    try:
        sso = boto3.client("sso", region_name=sess["sso_region"])
        accounts_list: list[AwsSsoRoleOption] = []
        acc_paginator = sso.get_paginator("list_accounts")
        for acc_page in acc_paginator.paginate(accessToken=access_token):
            for acc in acc_page.get("accountList", []):
                acc_id = str(acc.get("accountId", ""))
                acc_name = str(acc.get("accountName", acc_id))
                email = str(acc.get("emailAddress", ""))
                role_paginator = sso.get_paginator("list_account_roles")
                for role_page in role_paginator.paginate(accessToken=access_token, accountId=acc_id):
                    for r in role_page.get("roleList", []):
                        accounts_list.append(
                            AwsSsoRoleOption(
                                account_id=acc_id,
                                account_name=acc_name,
                                email_address=email,
                                role_name=str(r.get("roleName", "")),
                            )
                        )
        return AwsSsoPollResponse(authorized=True, pending=False, accounts=accounts_list)
    except (ClientError, BotoCoreError) as exc:
        return AwsSsoPollResponse(authorized=False, pending=False, error=f"Error listando cuentas SSO: {exc}")


def activate_sso_role(req: AwsSsoSelectRequest) -> AwsAccountInfo:
    """Exchange SSO access token for temporary role credentials and save/activate in SQLite."""
    cached = cache_db.get_cached_json(f"aws_sso_session:{req.session_id}")
    sess = cached[0] if cached and isinstance(cached[0], dict) else None
    if not sess or not sess.get("access_token"):
        raise AwsServiceError("Sesión SSO no autorizada o expirada. Inicia sesión nuevamente.")

    try:
        sso = boto3.client("sso", region_name=sess["sso_region"])
        creds = sso.get_role_credentials(
            accessToken=sess["access_token"],
            accountId=req.account_id,
            roleName=req.role_name,
        ).get("roleCredentials", {})
    except (ClientError, BotoCoreError) as exc:
        raise AwsServiceError(f"Error obteniendo credenciales del rol {req.role_name}: {exc}") from exc

    ak = str(creds.get("accessKeyId", ""))
    sk = str(creds.get("secretAccessKey", ""))
    st = str(creds.get("sessionToken", ""))
    if not ak or not sk:
        raise AwsServiceError("AWS SSO no devolvió credenciales válidas.")

    region = (req.region or sess["sso_region"] or "us-east-1").strip()
    ident = boto3.Session(
        aws_access_key_id=ak,
        aws_secret_access_key=sk,
        aws_session_token=st,
        region_name=region,
    ).client("sts").get_caller_identity()

    entry_id = uuid.uuid4().hex[:12]
    env_label = (req.environment or "DEV").strip().upper()
    label = req.label.strip() or f"{req.account_name or req.account_id} ({req.role_name})"

    data = _load_raw()
    data["accounts"].append(
        {
            "id": entry_id,
            "label": label,
            "environment": env_label,
            "region": region,
            "auth_type": "keys",
            "profile_name": "",
            "access_key_id": ak,
            "secret_access_key": sk,
            "session_token": st,
            "account_id": str(ident.get("Account", req.account_id)),
            "arn": str(ident.get("Arn", "")),
        }
    )
    if req.activate:
        data["active_account_id"] = entry_id
    _save_raw(data)

    return AwsAccountInfo(
        id=entry_id,
        label=label,
        environment=env_label,
        region=region,
        auth_type="keys",
        profile_name="",
        access_key_masked=_mask_key(ak),
        account_id=str(ident.get("Account", req.account_id)),
        arn=str(ident.get("Arn", "")),
        is_active=bool(req.activate),
    )


def get_status(account_id: str | None = None) -> AwsStatusResponse:
    try:
        session, meta = _build_session(account_id)
        ident = session.client("sts").get_caller_identity()
        return AwsStatusResponse(
            connected=True,
            label=str(meta.get("label", "")),
            environment=str(meta.get("environment", "")),
            region=str(meta.get("region", session.region_name or "us-east-1")),
            account_id=str(ident.get("Account", "")),
            arn=str(ident.get("Arn", "")),
            user_id=str(ident.get("UserId", "")),
        )
    except Exception as exc:
        meta = _get_active_entry() or {"label": "Entorno / ~/.aws default", "environment": "DEFAULT", "region": "us-east-1"}
        return AwsStatusResponse(
            connected=False,
            label=str(meta.get("label", "")),
            environment=str(meta.get("environment", "")),
            region=str(meta.get("region", "us-east-1")),
            error=str(exc),
        )


def list_ecs_deployments(name_filter: str = "", account_id: str | None = None) -> list[AwsEcsServiceInfo]:
    session, _ = _build_session(account_id)
    ecs = session.client("ecs")
    q = name_filter.strip().lower()
    results: list[AwsEcsServiceInfo] = []

    try:
        cluster_arns = ecs.list_clusters().get("clusterArns", [])
        task_def_images_cache: dict[str, list[str]] = {}

        for cluster_arn in cluster_arns:
            cluster_name = cluster_arn.split("/")[-1]
            paginator = ecs.get_paginator("list_services")
            service_arns: list[str] = []
            for page in paginator.paginate(cluster=cluster_arn):
                service_arns.extend(page.get("serviceArns", []))

            for i in range(0, len(service_arns), 10):
                batch = service_arns[i : i + 10]
                if not batch:
                    continue
                desc = ecs.describe_services(cluster=cluster_arn, services=batch).get("services", [])
                for svc in desc:
                    svc_name = str(svc.get("serviceName", ""))
                    if q and q not in svc_name.lower() and q not in cluster_name.lower():
                        continue
                    td_arn = str(svc.get("taskDefinition", ""))
                    td_short = td_arn.split("/")[-1] if td_arn else ""
                    if td_arn and td_arn not in task_def_images_cache:
                        try:
                            td = ecs.describe_task_definition(taskDefinition=td_arn).get("taskDefinition", {})
                            imgs = [str(c.get("image", "")) for c in td.get("containerDefinitions", []) if c.get("image")]
                            task_def_images_cache[td_arn] = imgs
                        except Exception:
                            task_def_images_cache[td_arn] = []

                    deployments = svc.get("deployments") or []
                    rollout_state = str(deployments[0].get("rolloutState")) if deployments else None
                    created_at = svc.get("createdAt")
                    results.append(
                        AwsEcsServiceInfo(
                            cluster=cluster_name,
                            service_name=svc_name,
                            status=str(svc.get("status", "")),
                            desired_count=int(svc.get("desiredCount", 0)),
                            running_count=int(svc.get("runningCount", 0)),
                            pending_count=int(svc.get("pendingCount", 0)),
                            task_definition=td_short,
                            images=task_def_images_cache.get(td_arn, []),
                            rollout_state=rollout_state,
                            created_at=created_at.isoformat() if hasattr(created_at, "isoformat") else None,
                        )
                    )
    except (ClientError, BotoCoreError, NoCredentialsError) as exc:
        raise AwsServiceError(f"Error consultando ECS: {exc}") from exc

    return sorted(results, key=lambda s: (s.cluster, s.service_name))


def list_lambdas(name_filter: str = "", account_id: str | None = None) -> list[AwsLambdaInfo]:
    session, _ = _build_session(account_id)
    lam = session.client("lambda")
    q = name_filter.strip().lower()
    results: list[AwsLambdaInfo] = []

    try:
        paginator = lam.get_paginator("list_functions")
        for page in paginator.paginate():
            for fn in page.get("Functions", []):
                fname = str(fn.get("FunctionName", ""))
                if q and q not in fname.lower():
                    continue
                log_group = str((fn.get("LoggingConfig") or {}).get("LogGroup") or f"/aws/lambda/{fname}")
                results.append(
                    AwsLambdaInfo(
                        function_name=fname,
                        runtime=str(fn.get("Runtime", "")),
                        state=str(fn.get("State", "Active") or "Active"),
                        last_modified=str(fn.get("LastModified", "")),
                        memory_size=int(fn.get("MemorySize", 0)),
                        timeout=int(fn.get("Timeout", 0)),
                        log_group=log_group,
                        description=str(fn.get("Description", "")),
                    )
                )
    except (ClientError, BotoCoreError, NoCredentialsError) as exc:
        raise AwsServiceError(f"Error consultando Lambda: {exc}") from exc

    return sorted(results, key=lambda f: f.function_name)


def list_codepipelines(name_filter: str = "", account_id: str | None = None) -> list[AwsCodePipelineInfo]:
    session, _ = _build_session(account_id)
    cp = session.client("codepipeline")
    q = name_filter.strip().lower()
    results: list[AwsCodePipelineInfo] = []

    try:
        pipelines = cp.list_pipelines().get("pipelines", [])
        for p in pipelines:
            pname = str(p.get("name", ""))
            if q and q not in pname.lower():
                continue
            stages: list[AwsCodePipelineStage] = []
            try:
                state = cp.get_pipeline_state(name=pname)
                for st in state.get("stageStates", []):
                    latest = (st.get("latestExecution") or {}).get("status") or "Unknown"
                    stages.append(AwsCodePipelineStage(name=str(st.get("stageName", "")), status=str(latest)))
            except Exception:
                pass
            updated = p.get("updated")
            results.append(
                AwsCodePipelineInfo(
                    name=pname,
                    version=int(p.get("version", 1)),
                    updated=updated.isoformat() if hasattr(updated, "isoformat") else None,
                    stages=stages,
                )
            )
    except (ClientError, BotoCoreError, NoCredentialsError) as exc:
        raise AwsServiceError(f"Error consultando CodePipeline: {exc}") from exc

    return sorted(results, key=lambda x: x.name)


def list_cloudfront_distributions(account_id: str | None = None) -> list[AwsCloudFrontInfo]:
    session, _ = _build_session(account_id)
    cf = session.client("cloudfront")
    results: list[AwsCloudFrontInfo] = []

    try:
        items = (cf.list_distributions().get("DistributionList") or {}).get("Items") or []
        for d in items:
            aliases = list((d.get("Aliases") or {}).get("Items") or [])
            origins = [str(o.get("DomainName", "")) for o in (d.get("Origins") or {}).get("Items") or [] if o.get("DomainName")]
            lm = d.get("LastModifiedTime")
            results.append(
                AwsCloudFrontInfo(
                    id=str(d.get("Id", "")),
                    domain_name=str(d.get("DomainName", "")),
                    aliases=aliases,
                    status=str(d.get("Status", "")),
                    enabled=bool(d.get("Enabled", True)),
                    origins=origins,
                    last_modified=lm.isoformat() if hasattr(lm, "isoformat") else None,
                )
            )
    except (ClientError, BotoCoreError, NoCredentialsError) as exc:
        raise AwsServiceError(f"Error consultando CloudFront: {exc}") from exc

    return sorted(results, key=lambda x: x.domain_name)


def list_log_groups(prefix: str = "", limit: int = 100, account_id: str | None = None) -> list[AwsLogGroupInfo]:
    session, _ = _build_session(account_id)
    logs = session.client("logs")
    results: list[AwsLogGroupInfo] = []

    try:
        kwargs: dict = {"limit": min(50, limit)}
        if prefix.strip():
            kwargs["logGroupNamePrefix"] = prefix.strip()
        paginator = logs.get_paginator("describe_log_groups")
        for page in paginator.paginate(**kwargs):
            for lg in page.get("logGroups", []):
                results.append(
                    AwsLogGroupInfo(
                        name=str(lg.get("logGroupName", "")),
                        stored_bytes=int(lg.get("storedBytes", 0)),
                        retention_days=lg.get("retentionInDays"),
                    )
                )
                if len(results) >= limit:
                    return results
    except (ClientError, BotoCoreError, NoCredentialsError) as exc:
        raise AwsServiceError(f"Error listando Log Groups: {exc}") from exc

    return results


def query_logs(
    log_group: str,
    filter_pattern: str = "",
    minutes: int = 60,
    limit: int = 100,
    account_id: str | None = None,
) -> list[AwsLogEventInfo]:
    if not log_group.strip():
        raise AwsServiceError("El nombre del Log Group es obligatorio.")
    session, _ = _build_session(account_id)
    logs = session.client("logs")
    start_ms = int((datetime.now(timezone.utc) - timedelta(minutes=max(1, minutes))).timestamp() * 1000)

    kwargs: dict = {
        "logGroupName": log_group.strip(),
        "startTime": start_ms,
        "limit": min(max(1, limit), 500),
    }
    if filter_pattern.strip():
        kwargs["filterPattern"] = filter_pattern.strip()

    try:
        resp = logs.filter_log_events(**kwargs)
        events = resp.get("events", [])
        results: list[AwsLogEventInfo] = []
        for ev in events:
            ts_ms = int(ev.get("timestamp", 0))
            ts_iso = datetime.fromtimestamp(ts_ms / 1000, tz=timezone.utc).isoformat()
            results.append(
                AwsLogEventInfo(
                    timestamp=ts_iso,
                    log_stream=str(ev.get("logStreamName", "")),
                    message=str(ev.get("message", "")).rstrip("\n"),
                )
            )
        return results
    except (ClientError, BotoCoreError, NoCredentialsError) as exc:
        raise AwsServiceError(f"Error consultando eventos en {log_group}: {exc}") from exc
