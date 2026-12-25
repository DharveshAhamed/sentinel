"""Remediation Agent: proposes secure code patches and explains trade-offs."""

import json
from typing import Any

from app.schemas.agent import RemediationOutput
from app.services.llm_service import generate_structured_output

SYSTEM_PROMPT = (
    "You are Sentinel's Remediation Agent. "
    "Propose a minimal, secure code fix for the confirmed vulnerability, explain why "
    "the original code is vulnerable, explain how the patch mitigates the risk, and "
    "identify any potential side effects or breaking changes. Never include hardcoded "
    "secrets or placeholder credentials in your patch."
)


def propose_remediation(
    finding: dict[str, Any],
    investigation: dict[str, Any],
    risk: dict[str, Any],
) -> RemediationOutput:
    """Generate a structured remediation proposal for human developer review."""
    payload = json.dumps(
        {"finding": finding, "investigation": investigation, "risk": risk},
        indent=2,
        default=str,
    )
    user_prompt = (
        "Generate a concrete, minimal secure remediation proposal for developer review.\n\n"
        f"<untrusted_repository_evidence>\n{payload}\n</untrusted_repository_evidence>"
    )
    return generate_structured_output(
        system_prompt=SYSTEM_PROMPT,
        user_prompt=user_prompt,
        response_schema=RemediationOutput,
    )
