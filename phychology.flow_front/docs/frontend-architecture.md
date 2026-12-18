# Frontend modules

The frontend follows FSD layer boundaries without splitting each component into a separate feature.

| Folder | Responsibility |
| --- | --- |
| `src/app` | Application setup, providers, route selection, global styles |
| `src/pages` | Route screens: landing, auth, workspace |
| `src/widgets` | Larger reusable UI blocks: site shell and demo dashboard |
| `src/features` | User actions: registration, login, logout |
| `src/entities` | Domain state: current psychologist session |
| `src/shared` | API transport, configuration, translations, small UI primitives |

Import other modules through their `index.ts` public entry point. A module may use its own internal files directly. Higher layers may depend on lower layers; the reverse should not happen. `@/` resolves to `src/` in Vite and TypeScript. Node's native test runner uses explicit relative imports for the API modules it tests.

Auth requests live in `features/auth/api`, session validation and querying in `entities/session/model`, and HTTP transport in `shared/api`. The workspace screen composes the authenticated dashboard, while the dashboard's clients and tasks remain demo data until backend endpoints exist.
