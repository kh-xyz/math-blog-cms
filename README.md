# Math Blog CMS

Write Markdown and LaTeX in your browser, preview equations as you type, and publish to GitHub Pages. Each published edit creates a Git commit. The reader and editor are static HTML, CSS and JavaScript. No build step or database is required.

**[Use this template](https://github.com/kh-xyz/math-blog-cms/generate)** · [Set up GitHub publishing](#publish-from-the-editor) · [Add to an existing website](#add-to-an-existing-website)

![Editor showing Markdown and the rendered computation of a disk's area using Stokes' theorem](editor.png)

## Start on your personal GitHub account

All steps below can be done in a browser. Replace `alice` with your GitHub username.

1. Choose **Use this template → Create a new repository**. Select your personal account as the owner. Choose **Public** for a free GitHub Pages site.
2. Name the repository **notes** to publish at `https://alice.github.io/notes/`. To use your account homepage instead, name it **alice.github.io**. If that repository already exists, [follow the existing site instructions](#add-to-an-existing-website).
3. In **your new repository**, open **Settings → Pages**. Under **Build and deployment**, choose **Deploy from a branch**, select **main** and **/docs**, then **Save**.
4. Once the Pages deployment finishes, click **Visit site**. Copy the full blog URL, including its final slash. Choose **Edit post** on the sample article or **New post** to start writing.

**The default is a browser-only demo.** Anyone can try the editor. “Save locally” changes only that browser's copy. Demo posts and drafts do not transfer to publishing mode. Copy any writing you want to keep before switching.

If you only want a static blog, you can edit [docs/posts.json](docs/posts.json) on GitHub and let Pages rebuild. To publish from the webpage, complete the one-time setup below.

## Publish from the editor

The GitHub App authorizes you. A small Cloudflare Worker verifies your numeric GitHub ID and commits posts and attached images to your repository. Use your own app and Worker for each site. Your domain can stay where it is.

### 1. Register your GitHub App

Open [New GitHub App](https://github.com/settings/apps/new) while signed in to your personal GitHub account. Here is an example for a repository named `notes`.

| Field | Example or choice |
| --- | --- |
| App name | A unique name such as `alice-notes-editor` |
| Homepage URL | `https://alice.github.io/notes/` |
| Redirect URI (callback URL) | `https://alice.github.io/notes/editor.html` |
| Wildcard matching | Off |
| User access token expiration | Keep enabled |
| Device flow, authorization during installation | Off |
| Webhook → Active | Uncheck |
| Repository permissions → Contents | Read and write |
| Other permissions | Leave defaults |
| Where can this app be installed? | Only on this account |

Click **Create GitHub App**. On the app page, choose **Install App → Install** on your own account, then **Only select repositories** and select just your blog repository.

From the app's settings, note its **Client ID** (different from App ID). Generate a **client secret** and keep it available for the next step. Put the secret only in the Worker's encrypted settings. Never commit it, paste it into `config.js`, or include it in screenshots.

### 2. Configure the Worker

1. Open `https://api.github.com/users/alice`, substituting your username. Find the top-level numeric `id` next to `login`. This is your **OWNER_ID**. It is different from the repository ID and App ID.
2. In [Cloudflare](https://dash.cloudflare.com/), go to **Workers & Pages → Create application**. Create a basic Worker, choose an available name and deploy the starter. Copy its HTTPS `workers.dev` address.
3. In the Worker, open **Settings → Variables and Secrets**. Add the values below and save/deploy. Use **Secret** for `CLIENT_SECRET` and **Text** for the others.
4. Open [worker/worker.mjs](worker/worker.mjs), copy the **raw** file contents, and replace the starter code in **Edit code**. Click **Deploy**.

| Variable | Example | Purpose |
| --- | --- | --- |
| `CLIENT_ID` | Your GitHub App client ID | Identifies your app |
| `CLIENT_SECRET` | Your GitHub App client secret | Encrypted Worker secret |
| `OWNER_ID` | `1234567` | Only this GitHub account can publish through the editor |
| `SITE_URL` | `https://alice.github.io/notes/` | Public blog directory, including the final slash |
| `REPO` | `alice/notes` | Owner and repository, without a URL or `.git` |
| `BRANCH` | `main` | Optional, defaults to `main` |
| `POSTS_PATH` | `docs/posts.json` | Optional, defaults to `docs/posts.json` relative to the repository root |

### 3. Connect the site

Open **docs/config.js** in your own repository, click the pencil icon, and replace the example values below with your own. Commit the changes to the branch used for Pages.

```js
window.blogConfig = {
  title: 'Alice’s math notes',
  home: 'https://alice.github.io/',
  clientId: 'YOUR_PUBLIC_CLIENT_ID',
  worker: 'https://your-worker.your-subdomain.workers.dev'
};
```

Use the Worker origin with no extra path. Leave `home` empty to hide the Home link. To start with an empty archive, replace the contents of `docs/posts.json` with `[]` before writing your first article.

### 4. Check your installation

After the Pages build completes, reload your site. The demo banner should disappear. Click **Sign in with GitHub**, authorize the app, and check that **New post** appears. Try a short example.

```markdown
## The boundary of a boundary

For a smooth differential form \(\omega\), we have

\[
  d(d\omega) = 0.
\]
```

Click **Publish**. Confirm that the commit appears in your repository and the article appears in a signed-out window after Pages rebuilds. Editing keeps the same article URL. Deleting a post leaves earlier versions in Git history. Use disposable, public content for tests.

## Add to an existing website

Copy the **contents** of `docs/` into a separate directory such as `blog/` inside your existing publishing folder. Keep the filenames and `styles/` directory intact. Link to it from your homepage with `<a href="./blog/">Blog</a>`. Leave your existing homepage and Pages source unchanged.

| Deployment | SITE_URL | POSTS_PATH |
| --- | --- | --- |
| Personal homepage repo publishing from `/docs` | `https://alice.github.io/` | `docs/posts.json` |
| Project repo named notes publishing from `/docs` | `https://alice.github.io/notes/` | `docs/posts.json` |
| Existing homepage publishing from root, blog in `blog/` | `https://alice.github.io/blog/` | `blog/posts.json` |
| Existing custom domain publishing from `/docs` | `https://example.org/blog/` | `docs/blog/posts.json` |

Always append `editor.html` to **SITE_URL** for the exact GitHub callback. Set **REPO** to the repository that contains the blog files, and install the app there. For another static host, configure it to redeploy from that GitHub branch after each push. It must serve the JSON and JavaScript files unchanged over HTTPS.

## Footnotes

Click **Footnote** or type an inline note after the relevant phrase.

```markdown
The result follows by Stokes' theorem.\footnote{See [the proof](https://example.org/proof) for the case $n^{2}=4$.}
```

Notes automatically follow the order of the references. Click a superscript to jump to its note at the end of the article and **↩** to return. You can also put a single HTTPS URL inside the braces. Keep each note within one paragraph.

## Screenshots and images

1. Put the cursor in the Markdown text. Paste a screenshot with **Ctrl+V** or **⌘V**, or click **Image…** to select PNG, JPEG or WebP files.
2. Replace `Image` inside the square brackets with a short description. Leave the generated file path intact.
3. Drag the bottom-right handle in the preview. Or focus the handle and use the arrow keys, with Shift for larger steps. Only width changes. The height follows the image proportions.
4. Choose **Center** (the default) or **Left** below the image in Preview. Add an optional plain-text caption in the adjacent field. The description in square brackets remains separate for screen readers.
5. Publish. The post and new images share one Git commit. Readers can tap a picture to enlarge it, then choose **Actual size** and pan. On screens up to 540 pixels wide, images set to at least 60% fill the reading column.

Draft and demo images live in this browser's IndexedDB. Clearing site data removes local copies. Publishing stores images beside the archive in `media/`. Deleting a post keeps the published files because other posts may reference them. Do not publish private images.

Images are re-encoded as static WebP (PNG fallback), up to 2560 pixels on the longest side. Limits are 20 MiB per input, 3 MB per converted file and 12 new images totalling up to 8 MB per publication. Publish in batches if necessary.

**Upgrading an existing install?** Redeploy the updated Worker as well as the frontend, including `images.js`. Keep your existing settings and posts. No additional GitHub permissions are required.

## Writing and customization

- Use Markdown, `\(x\)` or `$x$` for inline math and `\[ … \]` or `$$ … $$` for displays. Keep a single display together without blank lines. Select text and click a toolbar button to wrap it.
- The editor saves one local draft per article and one new draft per browser profile. Clearing site data removes drafts. Back up important writing separately.
- Customize colors and fonts in [main.css](docs/styles/main.css), layout in [blog.css](docs/styles/blog.css), and TeX macros in [blog.js](docs/blog.js).
- The archive is a JSON array with one stable `id`, ISO `date`, `title` and Markdown `body` per article. The editor handles JSON escaping. The Worker limits the whole archive to 1,000,000 bytes.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Page not found | Verify the Pages source, deployment status, repository name and URL. Omit `/docs` from the web address. |
| Demo banner remains | Check both public login settings and wait for the Pages deployment. |
| GitHub rejects the redirect | Match scheme, host, capitalization, subdirectory and `editor.html` exactly. |
| Worker cannot be reached | Check the Worker origin, required variables and trailing slash on SITE_URL. An ordinary visit to the Worker itself can return 403. It expects requests from the blog. |
| Login succeeds but publishing fails | Check OWNER_ID, app installation, Contents write permission, branch protection and POSTS_PATH. |
| Another version was committed | Copy your draft first, reload, discard the stale draft and review the published version before reapplying your edits. |
| Readers see older content | Check the Pages deployment under Actions. Signed-in reads go directly to GitHub through the Worker. |

## Security and development

This is a public, single-author blog. The Worker's owner check applies to CMS publishing. People with independent GitHub write access can still commit directly. Keep repositories sharing the same web origin trusted, since subdirectories share browser storage. Use a separate origin if you host untrusted projects.

The Worker exchanges an authorization code with PKCE and returns an encrypted session ticket bound to the configured site, repository, branch, archive, client and owner. Treat that ticket as a credential. It stays in tab storage for up to eight hours. Signing out clears the local copy. Revoke the app's authorization on GitHub if a token is compromised.

For a local demo, run `python -m http.server 8000 --bind 127.0.0.1 --directory docs` from the repository root and visit `http://127.0.0.1:8000/`. The frontend loads [Markdown-it](https://github.com/markdown-it/markdown-it) and [MathJax](https://www.mathjax.org/) from jsDelivr. Run `node --test` with Node.js 22+ for the Worker tests. They use mocked GitHub responses and need no credentials.

See the official guides to [GitHub templates](https://docs.github.com/en/repositories/creating-and-managing-repositories/creating-a-repository-from-a-template), [Pages publishing sources](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site), [GitHub App registration](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app) and [Cloudflare secrets](https://developers.cloudflare.com/workers/configuration/secrets/).

## License

[MIT](LICENSE). Keep the copyright and license notice with copies of the software.
