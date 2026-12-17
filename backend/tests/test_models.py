"""Verify all Sentinel core tables are registered on SQLAlchemy Base.metadata."""

from app.db.session import Base
import app.models  # noqa: F401

EXPECTED_TABLES = {
    "users",
    "organizations",
    "organization_members",
    "repositories",
    "scans",
    "vulnerabilities",
    "agents",
    "agent_tasks",
    "agent_logs",
    "remediation_proposals",
    "validation_results",
    "approvals",
    "reports",
}


def test_all_expected_tables_registered() -> None:
    registered = set(Base.metadata.tables.keys())
    missing = EXPECTED_TABLES - registered
    assert not missing, f"Missing tables in Base.metadata: {missing}"


def test_organization_member_unique_constraint() -> None:
    table = Base.metadata.tables["organization_members"]
    constraint_names = {c.name for c in table.constraints}
    assert "uq_org_member_org_user" in constraint_names
