# Practice

Use --song ID to bind actions. Preview changes with --dry-run. gcl open --song ID can open the desktop. Reading does not require playback. Examples below assume one live session and a selected song.

gcl selection get
gcl loop set --from 12.1 --to 18
gcl listen guitar
gcl channel left
gcl speed set 65
gcl metronome pattern 2111
gcl metronome count-in 1
gcl practice ramp --step 5 --every 3 --target 100
gcl clips create --name "练习" --selection --note "注意收音"
gcl clips list
gcl clips update ID --note "修订" --revision N
gcl clips open ID

Capture the current settings when creating a clip. The clip is editable in the player. Offline, provide --song and explicit times instead of --selection. Re-read before targeting an old revision. Never remove a clip or song unless requested. Use --yes for confirmed deletion. If playback is blocked in a browser, the user may need to activate the page.
