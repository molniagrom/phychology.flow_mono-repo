# Repository Guidelines

## Project Structure

This repository is a Vite single-page application built with React and TypeScript. Entry points are `src/main.tsx` and `src/App.tsx`; UI and styles live in `src/`. Landing-page copy is in `src/copy.ts`, dashboard copy in `src/dashboardCopy.ts`, public assets in `public/`, and product references in `tz/`. Vite outputs production files to `dist/`; do not edit generated output by hand.

## Reference Documentation

Load project context from the most specific document needed for the task. Product requirements and visual references are in `tz/therapy-saas-spec.md` and `tz/golden-orbit-design-system.md`; screen references are the images in `tz/`. If dedicated `design.md` or `structure.md` files are added later, use them for design-system rules and page structure respectively before changing UI.

## Development and Build Commands

- `npm install` installs dependencies from `package-lock.json`.
- `npm run dev` starts the local Vite development server with hot reload.
- `npm run build` runs TypeScript project checks and creates the production bundle in `dist/`.
- `npm run preview` serves the production bundle locally after a build.
- `npm run lint` runs ESLint across the repository.

There is no test script or test framework configured at present. Run `npm run build` and `npm run lint` to check changes.

## Code Style and Naming

Use TypeScript and React function components. Follow the existing style: two-space indentation, single-quoted strings, omitted semicolons, and trailing commas where useful. Name components and types in PascalCase (`Dashboard`), functions and variables in camelCase (`openPanel`), and CSS classes in descriptive kebab-case. Keep user-facing strings in locale copy modules; maintain Russian and English entries together.

## Testing Guidelines

No automated unit or browser tests are configured. For UI or copy changes, run the build and lint commands above, then check the affected page in the development server when practical. If tests are introduced, add a documented npm script and colocate tests with the relevant module using a clear `*.test.ts` or `*.test.tsx` suffix.

## Commits and Pull Requests

Git history was unavailable when this guide was prepared, so no repository-specific convention could be verified. Write concise, imperative subjects, for example `Update Russian dashboard copy`. Pull requests should explain the user-visible change, list validation results, link related issues, and include screenshots for visual changes.

## Configuration and Generated Files

Keep credentials and machine-specific settings out of source control. Update dependencies through the package manager so `package-lock.json` stays in sync. Treat `dist/` as build output, not source.
