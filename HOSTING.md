# Putting Plug-in Solar Preview online

    npm test
    npm run build      # makes dist/
    npm run preview    # check it at http://127.0.0.1:8131

`dist/` is the whole site. It needs no server, database or API keys.

## Recommended: GitHub Pages
The code and the live site stay in one place, and the site updates each time you push.
1. Push this folder to its own GitHub repository. On a free account it must be public.
2. In the repository, open Settings, then Pages.
3. Under "Build and deployment", choose "Deploy from a branch", then `main` and `/ (root)`, and save.
4. After a minute or two the link appears there: `https://<username>.github.io/<repository>/`.

No build is needed: GitHub serves `index.html` from the top folder. Keep the empty `.nojekyll` file, which tells GitHub to serve the files as they are.

## Other choice: Netlify or Cloudflare Pages
Upload `dist` at https://app.netlify.com/drop, or as assets in Cloudflare Pages. These also apply the extra security settings in `dist/_headers`, which GitHub Pages ignores. The main one is in `index.html` too, so it works everywhere.

## Before sharing
- The site asks search engines not to list it. Remove `noindex` from `index.html` and `scripts/build.mjs` when you want it found.
- To collect feedback, put a form link in `js/config.js`. A button then appears under the results.
- Re-check the law in `js/rules.js` and update its date.
- Copied links include the exact location. Tell testers to share them only with people they trust.

## Before a wide launch
- Address search uses Photon's free public server, which is for light use. Move to a paid or self-hosted service.
