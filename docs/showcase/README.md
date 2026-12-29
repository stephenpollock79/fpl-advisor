# Showcase captures

The real app, recorded on 29 December 2026 for Gameweek 18.

- `walkthrough.mp4`: a silent 58-second walkthrough at phone size
- `stills/`: ten screens from the same take
- `world.json`: the data behind those screens

**The projected points are sample figures**, worked out from FPL's own published
numbers, because Fantasy Football IQ's free file no longer carries projections.
The squad and fixtures are real. The calls, the arithmetic and the reasoning are the app's own.
In the video, the wait while a run works is sped up, and the opening pitch view
is held from the first still.

To record another take: `node scripts/showcase/sign-in.mjs` once, then
`node scripts/showcase/capture.mjs`. It writes to `showcase-output/`, which is
git-ignored because it also holds the saved sign-in. Copy across only the files
listed above, never `session.json`.
