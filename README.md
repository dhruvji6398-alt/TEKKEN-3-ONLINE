# TEKKEN 3 ONLINE

A browser-based Tekken 3 project scaffold with two intended play modes: local play against the CPU and private friend rooms.

## Important legal note

This repository does not include Tekken 3 game ROMs, PlayStation BIOS files, copyrighted game assets, or unauthorized modifications. Users must provide game files they are legally entitled to use. Do not upload or distribute copyrighted game files through this project.

## Current status

This is an early scaffold, not a finished multiplayer emulator. It includes a responsive frontend concept, local game-file selection, an EmulatorJS integration point, private room signalling using a Cloudflare Worker and Durable Objects, and locally stored control preferences.

**Online multiplayer is not yet complete or verified.** Room signalling by itself does not synchronize gameplay. A working two-player experience still needs input transport/bridging, deterministic timing or a suitable netplay implementation, and extensive testing. The control preference UI also needs to be connected to actual emulator input mapping.

## Planned modes

- **Play vs CPU:** run the game locally in the browser using user-supplied files.
- **Play with a friend:** create a private room and share its invite link. The host is Player 1; the invited player is Player 2. Each player should be able to choose a character in the game's own character-select screen and configure their controls.

There is no random matchmaking, public room browser, account system, or ranking system in the initial scope.

## Deployment outline

1. Deploy the `worker/` project to Cloudflare Workers with Durable Objects enabled.
2. Deploy the `public/` directory to Cloudflare Pages.
3. Set the frontend Worker URL in `public/config.js`.
4. Test local emulator startup with legally obtained game files before attempting online play.

See the project files for the current implementation and configuration. This project is experimental; browser support and emulator compatibility may vary.
