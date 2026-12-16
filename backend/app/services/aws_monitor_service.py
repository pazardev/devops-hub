"""Read-only AWS monitoring helpers: CloudWatch alarms/metrics, RDS and SQS."""

from datetime import datetime, timedelta, timezone

from botocore.exceptions import BotoCoreError, ClientError, NoCredentialsError

from app.services.aws_service import AwsServiceError, _build_session

_ERRORS = (ClientError, BotoCoreError, NoCredentialsError)


def list_alarms(state: str = "ALARM", name_prefix: str = "", account_id: str | None = None) -> list[dict]:
    """state: ALARM, OK, INSUFFICIENT_DATA or ALL."""
    session, _ = _build_session(account_id)
    cw = session.client("cloudwatch")
    kwargs: dict = {"AlarmTypes": ["MetricAlarm", "CompositeAlarm"]}
    if state.upper() != "ALL":
        kwargs["StateValue"] = state.upper()
    if name_prefix:
        kwargs["AlarmNamePrefix"] = name_prefix
    out: list[dict] = []
    try:
        for page in cw.get_paginator("describe_alarms").paginate(**kwargs):
            for a in page.get("MetricAlarms", []):
                out.append(
                    {
                        "name": a.get("AlarmName"),
                        "state": a.get("StateValue"),
                        "reason": a.get("StateReason"),
                        "updated": str(a.get("StateUpdatedTimestamp")),
                        "namespace": a.get("Namespace"),
                        "metric": a.get("MetricName"),
                        "dimensions": {d["Name"]: d["Value"] for d in a.get("Dimensions", [])},
                    }
                )
            for a in page.get("CompositeAlarms", []):
                out.append(
                    {
                        "name": a.get("AlarmName"),
                        "state": a.get("StateValue"),
                        "reason": a.get("StateReason"),
                        "updated": str(a.get("StateUpdatedTimestamp")),
                        "composite": True,
                    }
                )
    except _ERRORS as exc:
        raise AwsServiceError(f"Error consultando alarmas: {exc}") from exc
    return out


def get_metric(
    namespace: str,
    metric_name: str,
    dimensions: dict[str, str],
    minutes: int = 60,
    period: int = 300,
    stat: str = "Average",
    account_id: str | None = None,
) -> dict:
    """Fetch datapoints of one CloudWatch metric (e.g. AWS/Lambda Errors {FunctionName: x})."""
    session, _ = _build_session(account_id)
    cw = session.client("cloudwatch")
    end = datetime.now(timezone.utc)
    try:
        res = cw.get_metric_statistics(
            Namespace=namespace,
            MetricName=metric_name,
            Dimensions=[{"Name": k, "Value": v} for k, v in dimensions.items()],
            StartTime=end - timedelta(minutes=minutes),
            EndTime=end,
            Period=max(60, period),
            Statistics=[stat],
        )
    except _ERRORS as exc:
        raise AwsServiceError(f"Error consultando métrica: {exc}") from exc
    points = sorted(res.get("Datapoints", []), key=lambda p: p["Timestamp"])
    vals = [p[stat] for p in points]
    return {
        "namespace": namespace,
        "metric": metric_name,
        "stat": stat,
        "unit": points[0].get("Unit") if points else None,
        "min": min(vals) if vals else None,
        "max": max(vals) if vals else None,
        "last": vals[-1] if vals else None,
        "datapoints": [{"t": p["Timestamp"].isoformat(), "v": p[stat]} for p in points],
    }


def list_rds(name_filter: str = "", account_id: str | None = None) -> list[dict]:
    session, _ = _build_session(account_id)
    rds = session.client("rds")
    q = name_filter.lower()
    out: list[dict] = []
    try:
        for page in rds.get_paginator("describe_db_instances").paginate():
            for d in page.get("DBInstances", []):
                ident = d.get("DBInstanceIdentifier", "")
                if q and q not in ident.lower():
                    continue
                out.append(
                    {
                        "identifier": ident,
                        "status": d.get("DBInstanceStatus"),
                        "engine": f"{d.get('Engine')} {d.get('EngineVersion')}",
                        "class": d.get("DBInstanceClass"),
                        "multi_az": d.get("MultiAZ"),
                        "storage_gb": d.get("AllocatedStorage"),
                    }
                )
        for page in rds.get_paginator("describe_db_clusters").paginate():
            for c in page.get("DBClusters", []):
                ident = c.get("DBClusterIdentifier", "")
                if q and q not in ident.lower():
                    continue
                out.append(
                    {
                        "identifier": ident,
                        "status": c.get("Status"),
                        "engine": f"{c.get('Engine')} {c.get('EngineVersion')}",
                        "cluster": True,
                        "members": len(c.get("DBClusterMembers", [])),
                    }
                )
    except _ERRORS as exc:
        raise AwsServiceError(f"Error consultando RDS: {exc}") from exc
    return out


def list_sqs_queues(name_filter: str = "", account_id: str | None = None) -> list[dict]:
    session, _ = _build_session(account_id)
    sqs = session.client("sqs")
    out: list[dict] = []
    try:
        urls: list[str] = []
        for page in sqs.get_paginator("list_queues").paginate(QueueNamePrefix=name_filter or ""):
            urls.extend(page.get("QueueUrls", []))
        for url in urls[:100]:
            attrs = sqs.get_queue_attributes(QueueUrl=url, AttributeNames=["All"]).get("Attributes", {})
            out.append(
                {
                    "name": url.rsplit("/", 1)[-1],
                    "visible": int(attrs.get("ApproximateNumberOfMessages", 0)),
                    "in_flight": int(attrs.get("ApproximateNumberOfMessagesNotVisible", 0)),
                    "delayed": int(attrs.get("ApproximateNumberOfMessagesDelayed", 0)),
                    "has_dlq": "RedrivePolicy" in attrs,
                }
            )
    except _ERRORS as exc:
        raise AwsServiceError(f"Error consultando SQS: {exc}") from exc
    return out
