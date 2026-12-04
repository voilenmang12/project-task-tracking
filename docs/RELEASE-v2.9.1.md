# v2.9.1 — stale server lock

**Fixed**
- The server no longer refuses to start when `.local/server.lock` names a PID that Windows has since given to
  another program (for example `svchost`): a lock whose process is gone, belongs to another user or the system, or
  is not a Node process is taken over. A lock held by a live Node process is still kept.

No change to the API, the data or the skill.
