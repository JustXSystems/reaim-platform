# Pre-production

https://justxsystems.com/vidit runs on a server shared with other live products. Everything is driven from a developer machine with one script, `deploy/preprod.mjs`.

## Commands

| Goal | Command |
| --- | --- |
| Prepare the server, once. Safe to repeat | `npm run preprod:setup` |
| Deploy the current commit | `npm run preprod:deploy` |
| Deploy another commit, tag, or branch | `npm run preprod:deploy -- <commit>` |
| Go back to the release that ran before | `npm run preprod -- rollback` |
| See what is live, its health, and its memory | `npm run preprod -- status` |
| Show the user name and password | `npm run preprod -- access` |
| Read the logs of the live release | `npm run preprod -- logs` |
| Build without touching the server | `npm run preprod -- build` |
| Take the site down and keep the data | `npm run preprod -- detach` |

You need Node 22, git, ssh, and an ssh key the server accepts. Copy `deploy/preprod.env.example` to `deploy/.env.preprod` and set the path to your key. Git ignores that file. Docker is not needed on your machine.

Only committed work is deployed. The script says so when there are changes it leaves out.

## Access

The site asks for a password unless you open it, because the API has no sign-in of its own: anyone who can reach it can read, change, and delete projects. The password is made on the server during setup and stays in `/var/www/reaim-vidit/.env`.

- Open to anyone: `npm run preprod:setup -- --open`
- Password again: `npm run preprod:setup -- --protected`

Scripts, readers, and the sample drawings are served without the password. They hold no project data.

## Layout

```
Browser ── reads DWG and DXF itself, in a worker
   │
   ▼
nginx (shared, https)
   ├── /vidit/_next/static, /vidit/vendor, /vidit/samples   files on disk, compressed in advance
   ├── /vidit/api/*   →  FastAPI     127.0.0.1:8055 or 8056
   └── /vidit/*       →  Next.js     127.0.0.1:3055 or 3056
                              │
                              ▼
                        PostgreSQL, reachable only from the API containers
```

- **Drawings up to 100 MB never travel.** The browser reads them on the user's machine, so there is no upload to wait for and no load on the server. Only the finished layout is saved.
- **Files with their content in the name are cached for a year**, including the DWG reader, so it is downloaded once.
- **The build happens on your machine**, from a clean copy of the commit. The server has two cores, no swap, and other products to run.
- **Two slots take turns**, blue (3055, 8055) and green (3056, 8056). The new release starts beside the live one.

## What a deployment does

1. Builds the commit and uploads the result. Samples and readers are uploaded only when they changed.
2. Backs up the database. The last fourteen backups are kept.
3. Starts the release in the free slot and waits until the web app, API, and database are healthy.
4. Switches nginx, then asks for the API, the studio page, a script, and the DWG and PDF readers at the public address.
5. Stops the earlier release, or puts it back if any check failed.

Rolling back switches the code, not the database. To restore a backup, on the server:

```bash
gzip -dc /var/www/reaim-vidit/backups/db/<file>.sql.gz | docker exec -i reaim-db psql -U reaim -d reaim
```

## What is changed on the server

| Place | Content |
| --- | --- |
| `/var/www/reaim-vidit` | Releases, passwords, backups |
| `/etc/nginx/sites-available/justxsystems.com` | One added `include` line, marked `ReAIM pre-production` |
| `/etc/nginx/snippets/reaim-vidit.conf`, `reaim-vidit-access.conf` | Routes and access |
| `/etc/nginx/conf.d/reaim-vidit.conf` | Which slot is live |
| `/etc/nginx/reaim-vidit.htpasswd` | The password, hashed |
| Docker | Projects `reaim-db`, `reaim-blue`, `reaim-green` |

Every nginx change is backed up in `/var/www/reaim-vidit/backups/nginx`, tested with `nginx -t`, and undone if nginx rejects it.
