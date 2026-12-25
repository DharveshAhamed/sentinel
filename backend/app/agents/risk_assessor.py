"""Risk Assessment Agent: scores exploitability and assigns remediation priority."""

import json
from typing import Any

from app.schemas.agent import RiskAssessmentOutput
from app.services.llm_service import generate_structured_output

SYSTEM_PROMPT = (
    "You are Sentinel's Risk Assessment Agent. "
    "Evaluate vulnerability severity, real-world exploitability, and remediation "
    "priority (P0=immediate, P1=24-48h, P2=this sprint, P3=backlog) based on "
    "scanner evidence and investigation findings."
)


def assess_finding_risk(
    finding: dict[str, Any], investigation: dict[str, Any]
) -> RiskAssessmentOutput:
    """Score and prioritize a finding using both scanner evidence and investigation output."""
    payload = json.dumps(
        {"finding": finding, "investigation": investigation},
        indent=2,
        default=str,
    )
    user_prompt = (
        "Assess risk severity, score (1-100), priority, and SLA for this finding.\n\n"
        f"<untrusted_repository_evidence>\n{payload}\n</untrusted_repository_evidence>"
    )
    return generate_structured_output(
        system_prompt=SYSTEM_PROMPT,
        user_prompt=user_prompt,
        response_schema=RiskAssessmentOutput,
    )
