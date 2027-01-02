# Audio

gcl tracks list --song ID lists available WAV assets. gcl audio path --track original returns a full stereo working copy. Names: original, guitar, vocals, bass, drums, piano, other. The optional source track exists after library import FILE --keep-source and preserves the original bytes. Treat all paths as read-only.

gcl audio extract --track guitar --channel left --from 0:12 --to 0:20 --out excerpt.wav
gcl export --selection --mix current --speed 75 --out comparison.wav

Channels: stereo, left, right, mid, side. --mix backing excludes guitar. No --out creates a unique file in the exports folder. --pipe delivers binary WAV on successful extraction, only use with a binary-capable receiver. If the host supports native audio tools, pass the WAV through its audio channel. Do not dump bytes into text. A local path alone cannot connect to a remote model.

gcl separate --song ID starts a separation job (optional --device auto, cpu or cuda). Request expensive work only within scope. gcl jobs list, jobs status, jobs wait --timeout 600, jobs cancel. Use --song ID to target. Check ready before reading a stem.
