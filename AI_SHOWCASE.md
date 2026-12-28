# AI-Powered Workflow Story — Building VectorScout with JetBrains

> **"See the round before it happens."**

## Which JetBrains Tools We Used & What Each One Did

- **JetBrains PyCharm + Run Configurations (`.idea/runConfigurations/`):** Built and debugged the streaming Python pipeline that turns 817 pro VALORANT series (40,600+ rounds) into compact team scouting summaries without ever touching raw files in Git.
- **JetBrains WebStorm:** Authored, type-checked, and refactored the TypeScript/React war-room UI, 3D holographic table, and custom WebGL2 first-person shader (`webglMapPov.ts`).
- **JetBrains Air & AI Coding Agent Junie (`.junie/guidelines.md`):** Guided rapid feature iterations using strict repo rules in `.junie/guidelines.md` — enforcing zero raw-data commits, deterministic unit tests, and instant build checks on every change.

## How AI Accelerated Our Hardest Challenges

1. **Turning Raw Logs into Instant Visual Insight:** Instead of writing one-off scripts, we used Junie inside JetBrains to generate clean, tested aggregation steps and verify every single team stat against real pro rounds (`17/17` Vitest tests passing).
2. **From 2D Minimap to Live 3D First-Person POV:** Iterating on WebGL2 raytracing shaders usually takes days of trial and error. Paired with WebStorm's live inspection and Air/Junie agent loops, we went from a flat map to an interactive first-person 3D walkthrough with live volumetric smokes and Operator lasers in a single sprint.
3. **Zero-Leak Safety by Design:** Every AI-assisted edit ran through our automated CI guard (`Zero-GRID-Leak Guard`) and automated Playwright visual checks so zero raw GRID files or UI bugs ever shipped.

*Full JetBrains project evidence is committed in [`.idea/`](./.idea/) and [`.junie/guidelines.md`](./.junie/guidelines.md).*
