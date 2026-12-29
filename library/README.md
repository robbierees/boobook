# The Boobook add-on library

This folder is the shared shelf of **packs**. A pack is a small text file of settings that installs with one click from **Tools, Add-on library** inside Boobook.

A pack can hold any mix of:

- a **workspace** (which add-ons go on a screen, and how big),
- a set of **indicators** with their settings,
- a colour **theme**,
- a **share list** (tickers for "My share list"),
- a **screener set-up** (timeframe and rules),
- **playbook notes** (plain-text strategy notes your AI reads).

A pack is **settings only, never code**. Boobook checks every pack against fixed lists before showing it, and drops anything it does not recognise, so a pack cannot run anything on your computer. Playbook notes are text your AI will read, so the library shows you the full text before you install it.

## Share a pack with a friend

In Boobook open **Tools, Add-on library, Share yours**. Tick what to include, give it a name, and press **Download the pack file**. Send them the file. They open the same screen and press **Import a pack file**.

## Add your pack to this public shelf

1. Make the pack file as above.
2. Ask your AI: *"Add this pack to library/community.json in the Boobook repository and open a pull request."* (Or do it by hand: paste the pack into the `packs` list in `community.json`.)
3. Give it an `id` nobody else has used (lower-case letters, numbers and dashes).
4. The pull request is read by a person before it is merged. Once merged, everyone sees it in their library within the hour.

Run `npx vitest run tests/packs.test.ts` first: it checks every pack in `community.json`.

## Want new code, not just settings?

A brand-new indicator or add-on is code, and code is not installed with one click on purpose. Share the file (indicators are one file each in `shared/indicators/plugins`) and let the other person's AI read it and add it. `BUILD-ON-IT.md` explains how.

## Running your own shelf

If you have your own copy of the repository on GitHub, put its `owner/name` in **Settings, Add-on library: GitHub repository** and Boobook reads `library/community.json` from there instead.
