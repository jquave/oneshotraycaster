# ASCII Raycaster

Small browser raycasting demo with:

- A plain text level file in `levels/arena.txt`
- Enemies that chase and damage the player
- Hitscan pistol, health, medkits, minimap, and restart/load controls

## Run

Serve the folder as static files:

```bash
cd /Users/jquave/src/Raycaster
python3 -m http.server
```

Then open `http://localhost:8000/`.

If you open `index.html` directly from disk, the game still works with an embedded fallback map, and you can press `L` to load a text file manually.

## GitHub Pages

This project is set up to deploy as a plain static site with no build step.

1. Put the project at the root of a GitHub repository.
2. Push the repo to GitHub with the default branch named `main`.
3. In GitHub, enable Pages to deploy from GitHub Actions.
4. The included workflow at `.github/workflows/pages.yml` will publish the site.

The game loads its bundled map relative to the module URL, so it works from both root Pages sites and repo subpaths like `https://username.github.io/repo-name/`.

## Level format

- `#` wall
- `.` floor
- `@` player spawn facing east
- `<`, `>`, `^`, `v` player spawn with facing
- `E` enemy
- `H` medkit
- Lines starting with `;` are comments
