# Tune out

Open `index.html` in a browser. It is one file, works offline and loads nothing from the network. To host it, upload that file anywhere.

To change it, edit the files in `src/` and run `python3 src/build.py`, which writes `index.html` again.

- `page.html`: markup and styles
- `sound.js`: generated sounds, recordings, levels
- `voice.js`: how loud a mix must be to hide a voice
- `scene.js`: the landscape
- `app.js`: controls, saved state, volume scale, timers

## License

The code is under the [MIT License](LICENSE). The recordings and font are not: they keep their own licenses, listed below. `index.html` contains copies of them, so the same applies there.

## Credits

Recordings come from the [Blanket](https://github.com/rafaelmardojai/blanket) project, which lists these licenses. They were trimmed, filtered and re-encoded.

- Beach: [Luftrum](https://freesound.org/people/Luftrum/sounds/48412/), CC BY. Keep this credit if you share the page.
- Birds: [kvgarlic](https://freesound.org/people/kvgarlic/sounds/156826/), CC0
- Fire: [ezwa](https://soundbible.com/1543-Fireplace.html), public domain
- Font: Figtree, SIL Open Font License (`src/figtree-OFL.txt`)
