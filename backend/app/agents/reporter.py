"""Reporting Agent: summarizes scan findings and agent activities for developers."""

import json
from typing import Any

from app.schemas.agent import SecurityReportOutput
from app.services.llm_service import generate_structured_output

SYSTEM_PROMPT = (
    "You are Sentinel's Reporting Agent. "
    "Write a clear, concise, developer-friendly security assessment report based ONLY "
    "on the provided scan summary and agent outputs. Never invent findings."
)


def generate_security_report(
    repository_name: str,
    branch: str,
    commit_sha: str,
    findings_summary: list[dict[str, Any]],
) -> SecurityReportOutput:
    """Synthesize a structured security report for a completed scan."""
    payload = json.dumps(
        {
            "repository": repository_name,
            "branch": branch,
            "commit_sha": commit_sha,
            "total_findings_analyzed": len(findings_summary),
            "findings": findings_summary,
        },
        indent=2,
        default=str,
    )
    user_prompt = (
        "Summarize the security posture, key findings, and recommended next steps.\n\n"
        f"<untrusted_repository_evidence>\n{payload}\n</untrusted_repository_evidence>"
    )
    return generate_structured_output(
        system_prompt=SYSTEM_PROMPT,
        user_prompt=user_prompt,
        response_schema=SecurityReportOutput,
    )
