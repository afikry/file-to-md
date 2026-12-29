# Publishing File to Markdown

This guide explains how to put the app on the internet. You do not need to be a developer to follow it, but you do need access to the GitHub repository, `afikry/file-to-md`.

Read these facts first:

- The app is a set of static files. A host only needs to serve them. No database or server code runs.
- Building the app takes one command, `npm run build`. It needs Node.js 22 or newer. The result is a folder called `dist`. That folder is what the host publishes.
- The repository is private. Netlify, Cloudflare Pages and Vercel can read a private repository once you give them access. GitHub Pages is different; see its section.
- The code on the `main` branch is the version that goes live.

Pick one host. You can switch later.

## Netlify

1. Sign in to Netlify with your GitHub account.
2. Start a new site from an existing repository. Choose GitHub, then select `afikry/file-to-md`. If Netlify asks for access, allow it for this repository only.
3. Check the build settings. They should already read: build command `npm run build`, publish directory `dist`. The file `netlify.toml` in the repository sets them and sets Node.js 22.
4. Start the deploy and wait for it to finish.
5. Open the address Netlify shows you. Add a file to check that conversion works.

The file `public/_headers` sets the security headers. Netlify reads it from the published folder.

## Cloudflare Pages

1. Sign in to Cloudflare and open the Pages section of the dashboard.
2. Create a project that connects to GitHub. Allow access to `afikry/file-to-md` only.
3. Set the build command to `npm run build`.
4. Set the build output directory to `dist`.
5. Add an environment variable named `NODE_VERSION` with the value `22`. Cloudflare does not read a configuration file from this repository, so this step is needed.
6. Save and deploy. Open the address Cloudflare shows you and add a file to check it works.

Cloudflare reads `public/_headers` from the published folder, so the security headers apply.

## Vercel

1. Sign in to Vercel with your GitHub account.
2. Import the project from GitHub and select `afikry/file-to-md`.
3. Check the settings. `vercel.json` in the repository already sets the framework to Vite, the build command to `npm run build` and the output folder to `dist`. The values should match.
4. Check that the Node.js version for the project is 22. The file `package.json` asks for Node.js 22 or newer. Change the project setting if it shows an older version.
5. Deploy and open the address Vercel shows you.

Vercel applies the headers in `vercel.json`.

## GitHub Pages

GitHub Pages can publish this app, with two limits. The site is published only when you start it by hand. It also cannot set the security headers, so the app relies on the policy written into its HTML.

1. Check the repository visibility. Pages from a private repository needs a paid GitHub plan. Without one, the repository must be public. If neither applies, use another host.
2. In the repository settings, open the Pages page. Set the source to "GitHub Actions".
3. Open the Actions tab and select the workflow named "Deploy to GitHub Pages". Start it by hand.
4. The workflow runs the full checks first. If a check fails, nothing is published. Read the log, fix the problem on `main`, and start the workflow again.
5. When the run finishes, the address appears on the run page. For a project site it has this form: `https://afikry.github.io/file-to-md/`. The app works under that folder name.

Pushing code to GitHub does not publish the site on GitHub Pages. You must start the workflow again after each change you want live.

## Docker

Use Docker when you run the app on your own server or computer. The container serves the app with nginx on port 8080.

1. Install Docker on the machine.
2. Open a terminal in the repository folder and build the image:

   ```bash
   docker build -t file-to-md .
   ```

3. Start it:

   ```bash
   docker run --rm -p 8080:8080 file-to-md
   ```

4. Open http://localhost:8080/ in a browser. The address http://localhost:8080/healthz should answer `ok`.
5. For public use, put the container behind a host that provides HTTPS. The container speaks plain HTTP only.

## Custom domain

A custom domain is an address such as `files.example.com`. You need to own the domain.

1. In the host's settings for the site, add the domain.
2. The host shows one or more DNS records. Add them at the company where you bought the domain. Use the exact values the host shows.
3. Wait. DNS changes can take minutes to hours.
4. The host issues an HTTPS certificate once the records point to it. Turn on HTTPS redirection if the host offers it.

On GitHub Pages, the same steps are in the Pages settings. Enable "Enforce HTTPS" when it becomes available.

### What to add once you know the domain

The app has no canonical address and no image for link previews. When the domain is final, add these:

1. In `index.html`, inside `<head>`, add a canonical link. Use your real address:

   ```html
   <link rel="canonical" href="https://YOUR-DOMAIN/" />
   ```

2. In the same place, add the page address for link previews:

   ```html
   <meta property="og:url" content="https://YOUR-DOMAIN/" />
   <meta property="og:image" content="https://YOUR-DOMAIN/og.png" />
   <meta property="og:image:width" content="1200" />
   <meta property="og:image:height" content="630" />
   ```

3. Make a picture 1200 pixels wide and 630 pixels high. Save it as `public/og.png`.
4. In `vite.config.ts`, the offline cache includes all PNG files. Stop the picture from being cached by adding it to `globIgnores`:

   ```ts
   globIgnores: ['pdfjs/**', 'og.png'],
   ```

5. If you publish to GitHub Pages, use the Pages address in the canonical link and in `og:url`, including the `/file-to-md/` folder.
6. Run `npm run build` and check that `dist/og.png` exists.

## How updates reach visitors

- Netlify, Cloudflare Pages and Vercel usually deploy again each time code is pushed to `main`. Check the automatic deploy setting in the project.
- GitHub Pages deploys only when you start its workflow.
- Visitors who already have the app open see a banner, "A new version is ready", with a Reload button and a Later button. The app does not reload by itself. Reloading clears the files in the list, so the visitor chooses when it happens.
- A visitor gets the new version when they choose Reload.

## Rollback

Undo a release when the new version has a serious problem.

- Netlify, Cloudflare Pages and Vercel keep the history of every deploy. Open the deploy list in the project and make an earlier good deploy live again.
- GitHub Pages and the Git history: undo the change on `main` and push. Then start the GitHub Pages workflow again. To undo one commit, ask a developer to run `git revert` on that commit, or do it in the GitHub web interface if it offers that.
- Docker: keep the previous image. Start that image again with the same `docker run` command.

After a rollback, check the live site by converting one file.
