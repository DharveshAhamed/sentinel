"""Vulnerability Investigation Agent: analyzes scanner evidence and attack paths."""

import json
from typing import Any

from app.schemas.agent import InvestigationOutput
from app.services.llm_service import generate_structured_output

SYSTEM_PROMPT = (
    "You are Sentinel's Vulnerability Investigation Agent. "
    "Examine scanner-confirmed evidence objectively. Distinguish verified technical "
    "evidence from assumptions, identify plausible attack paths, and state any "
    "uncertainty clearly when full surrounding code context is unavailable."
)


def investigate_finding(finding: dict[str, Any]) -> InvestigationOutput:
    """Analyze a single normalized vulnerability finding using the local LLM."""
    evidence_json = json.dumps(finding, indent=2, default=str)
    user_prompt = (
        "Investigate the following scanner-detected finding and produce a structured "
        "investigation report.\n\n"
        f"<untrusted_repository_evidence>\n{evidence_json}\n</untrusted_repository_evidence>"
    )
    return generate_structured_output(
        system_prompt=SYSTEM_PROMPT,
        user_prompt=user_prompt,
        response_schema=InvestigationOutput,
    )
