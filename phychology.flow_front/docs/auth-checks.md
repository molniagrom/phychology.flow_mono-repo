# Auth integration checks

Roadmap: phase 1, steps 7–11. The product currently has only health and auth API routes. The existing dashboard is retained with a visible demo-data notice; its clients/tasks remain mock data until their API phase. Authentication and sign-out use the real backend.

| Scenario | Expected | Actual | Status |
| --- | --- | --- | --- |
| Register a synthetic psychologist | 201, then separate login | Redirected to login with success notice | Pass |
| Sign in | 200 and protected workspace | Workspace showed the API user's name | Pass |
| Reload protected workspace | Session restored through `/me` | Same user remained signed in | Pass |
| Sign out | 204, then login | Login opened | Pass |
| Open workspace after logout | `/me` 401, redirect | Redirected to login | Pass |
| Empty login form | Client validation, no POST | Field errors appeared | Pass |

Automated frontend tests cover HTTP 200/204/500, network rejection, malformed data, session 401/500 distinction and auth request bodies. Backend integration tests use the isolated test PostgreSQL database. Browser checks used localhost and synthetic data. Offline UI, narrow-screen layout and browser-level duplicate-submit behavior remain to be checked.

Steps 7–9: completed for the existing `/login`, `/register`, `/psychologist/dashboard`, and `/psychologist/mobile` URLs while preserving the dashboard. Steps 10–11: the scenarios above and automated API boundary checks passed; the remaining manual browser checks above are the next roadmap work before marking the module fully complete. No backend endpoint was changed.
