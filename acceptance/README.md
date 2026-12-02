# framework-runtime-acceptance

Holdout acceptance tests for the framework-runtime service framework. It runs the Gherkin requirement files in `..\spec\requirements\` with cucumber-js against the framework packages. The feature files are read where they are; nothing is copied here.

Anyone building the framework packages must not read this folder, for the same reason they must not read the cases: see `..\AGENTS.md`.

Status: scaffold only. There are no step definitions yet, so every step is undefined.

## Run

Node 22.15 or later. If Node is not on PATH, prepend `$env:LOCALAPPDATA\Programs\nodejs`.

```powershell
npm install
npm run test:dry                              # parse every feature, match steps, run nothing
npm test                                      # run everything
$env:AREA = 'auth'; npm test                  # one area (a folder under the requirements dir)
npm test -- ../spec/requirements/auth/valid-token.feature                                     # one file
$env:REQUIREMENTS_DIR = 'D:/other/requirements'; npm test                                     # another requirements folder
```

`AREA` and `REQUIREMENTS_DIR` are environment variables; clear them with `Remove-Item Env:AREA`. When a single file (or files from one area) is named on the command line, only `steps/shared/` and that area's steps are loaded.

## Where steps go

- `steps/shared/`: steps used by more than one area.
- `steps/<area>/`: steps used by one area, in a folder named after the requirements folder (`steps/auth/`, `steps/tenancy/`, ...).
- `support/`: the World class and other helpers.

Step files are TypeScript and are loaded as is by Node, so use only erasable syntax (no enums, no parameter properties).

## Step vocabulary

`step-vocabulary.md` lists every distinct step pattern with its count and areas, to decide what goes in `steps/shared/`. Regenerate it after the feature files change:

```powershell
npm run vocabulary
```

The script is `scripts/step-vocabulary.ts`.
