"""Grant or revoke LLUVIA staff roles from the command line (never through the API).

    python -m app.staff list
    python -m app.staff grant <user-uuid> support|admin --by "name of the person granting"
    python -m app.staff revoke <user-uuid> --by "…"

Run it where the production database is reachable (e.g. a one-off Cloud Run job). Each change is audited.
`support` can read the admin area and resolve abuse reports; `admin` can also change feature flags and give
per-account grants. Neither role can read diary entries, Vault data, letters, moods, memories, private media or
AI conversations: the admin API has no endpoint that returns them.
"""

from __future__ import annotations

import argparse
import asyncio
import uuid

from sqlalchemy import select

from app.core.db import get_engine, session_scope
from app.models import AuditLog, Profile, StaffRole


async def run(args: argparse.Namespace) -> int:
    get_engine()
    async with session_scope() as session:
        if args.cmd == "list":
            for r in (await session.scalars(select(StaffRole).order_by(StaffRole.granted_at))).all():
                print(f"{r.user_id}  {r.role:8}  granted {r.granted_at:%Y-%m-%d} by {r.granted_by}")
            return 0
        user_id = uuid.UUID(args.user_id)
        if await session.get(Profile, user_id) is None:
            print("No account with that id.")
            return 1
        row = await session.get(StaffRole, user_id)
        if args.cmd == "grant":
            if row is None:
                row = StaffRole(user_id=user_id, role=args.role, granted_by=args.by[:120])
                session.add(row)
            else:
                row.role, row.granted_by = args.role, args.by[:120]
        elif row is not None:
            await session.delete(row)
        session.add(AuditLog(actor_id=None, action=f"staff.{args.cmd}", target_type="profile", target_id=str(user_id),
                             metadata_={"role": getattr(args, "role", None), "by": args.by[:120], "via": "cli"}))
        await session.commit()
        print(f"{args.cmd} done for {user_id}")
        return 0


def main() -> None:
    p = argparse.ArgumentParser(prog="python -m app.staff", description=__doc__.split("\n")[0])
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("list")
    g = sub.add_parser("grant")
    g.add_argument("user_id")
    g.add_argument("role", choices=["support", "admin"])
    g.add_argument("--by", required=True, help="who is granting this (recorded in the audit log)")
    r = sub.add_parser("revoke")
    r.add_argument("user_id")
    r.add_argument("--by", required=True)
    raise SystemExit(asyncio.run(run(p.parse_args())))


if __name__ == "__main__":
    main()
