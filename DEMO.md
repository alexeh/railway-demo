# Demo runbook

The click path for the live demo, in order. Roughly twelve minutes at a
comfortable pace.

## Links to have open

Three tabs, in this order, and nothing else:

1. The Railway canvas — https://railway.com/project/66ce4e5e-6c8a-4751-9eed-4706d37a9046
2. The frontend — https://web-production-aeae7d.up.railway.app
3. The repo — https://github.com/alexeh/railway-demo

## Before you start

Do these ten minutes before, not on stage.

- Open the frontend once and check the badge says `production` and all three
  pills (Database, Redis, Bucket) are green. If a pill is red, fix that first;
  nothing later in the demo will work.
- Check there are twelve trees with photos. If the list is empty, seed it from
  `apps/api`:
  `railway run --service api --environment production sh -c 'DATABASE_URL=$DATABASE_PUBLIC_URL npm run seed'`
- Have a photo file ready on the desktop. Something obviously not a tree is
  funnier and easier to spot.
- Zoom the browser to about 150%. The frontend is built for a projector but the
  Railway dashboard is not.
- Close any pull request left open from a previous run.

## 1. The canvas

Start on the Railway canvas.

Five boxes: `web`, `api`, `Postgres`, `Redis`, `assets`. Point at each one and
say what it is in a sentence. The thing to notice is that this is a whole
system, not a single app — a frontend, an API, a database, a cache and a storage
bucket, five moving parts that all have to agree with each other.

Say the line that sets up the rest of the talk: everything that follows is about
how you get a second copy of all five, correctly wired, without doing any work.

## 2. Reference variables

Click `api`, then the Variables tab.

Point at `DATABASE_URL`. It does not say a host and a password — it says
`${{Postgres.DATABASE_URL}}`. Click the eye icon so the resolved value appears
underneath. That is the whole mechanism: the API asks for "whatever the Postgres
in my environment calls its connection string", and Railway answers.

Scroll down to `CORS_ORIGIN` — `https://${{web.RAILWAY_PUBLIC_DOMAIN}}` — and
say the same thing works across two of your own services, not just databases.

Do not linger, and do not read a credential out loud. The point is that there is
no credential written down anywhere in this project. Every value on that screen
is a reference, and nobody had to remember any of them when a new environment
appeared.

## 3. The seeded data

Switch to the frontend tab.

Top left: the environment badge, reading `production`. Get the audience to
notice it now, because it is the thing that changes later.

Underneath: Database, Redis, Bucket, all green. That is `/health` asking each
dependency whether it is really there.

Then the trees. Seventy-six of them, with photos on some. The rows came out of
Postgres, the photos came out of the bucket. Real data, not a screenshot.

Now show where it lives. Open the Postgres service and click the Data tab.
Eight tables, and you can walk the model in front of them: open `projects`,
then `plots`, then `trees`, then the `measurements` for one tree. Point out
that this is the stock Postgres service — nobody installed a database client,
and this is exactly the browser you lose the moment you run your own image.

If someone asks whether the API sees the same model, open `/model` on the api
domain. It reads the schema out of the catalog at request time: same eight
tables, same foreign keys, same row counts.

## 4. The cache: miss, then hit

Press Refresh once. The badge next to it goes amber: CACHE MISS, and a number of
milliseconds.

Press Refresh again, straight away. Green: CACHE HIT, and a much smaller number.

That is Redis. The API caches the list for thirty seconds, and it tells you
which of the two happened, so you can see the cache rather than take it on
faith.

If you get a HIT on the first press, the cache was still warm from your own
check earlier. Add a tree (next step) — that clears the cache — and come back
to this.

## 5. Adding a tree and a photo

In the panel on the right, fill in the form: species, planted date, latitude and
longitude. Press Add tree.

It appears at the top of the list with no photo. Two things happened: a row was
written to Postgres, and the cache was cleared, which is why the indicator went
back to MISS.

On that new card, press Add photo and pick the file from the desktop. It appears
in the card a second later.

Say what that path was: the browser posted the file to the API, the API put the
object in the bucket, and the image you are looking at is being served back from
that bucket through a presigned URL that expires in fifteen minutes. Three of
the five services just did something, in one click.

## 6. Open a pull request

Now the actual point of the talk.

Switch to the GitHub tab and open a pull request. Any tiny change — a word in
the README on a branch you prepared earlier is fine. Nothing about the change
matters.

Go back to the Railway canvas and switch the environment picker from
`production` to the new `pr-<n>` entry. A second canvas appears with the same
five boxes, building.

While it builds, say what Railway just did: it copied the environment, which
means it copied the configuration, not the data. Every reference variable in the
new environment resolves to the new environment's own Postgres, its own Redis,
its own bucket. Nobody edited a variable. Nobody could have forgotten one.

When `web` goes green, open its domain — Railway shows the URL on the service.

Two things to point out immediately:

- The badge reads `pr-<n>`, not `production`. This is a different stack.
- The list is empty. "No trees yet." Its database is brand new. The eight
  tables are already there, created when the API booted, but nothing has put a
  row in them.

Now fill it, from your terminal, while they watch:

```
cd apps/api
railway run --service api --environment railway-demo-pr-<n> \
  sh -c 'DATABASE_URL=$DATABASE_PUBLIC_URL npm run seed'
```

It takes about seven seconds and prints the row counts. Refresh the preview and
the whole registry is there — in its own database, with its own bucket. Note
the bucket name in the seed output: it is not the production one.

Then add a tree here, and upload a photo to it. Then go back to the production tab
and refresh. Nothing changed. The new tree is not there, the new photo is not
there. Two stacks, no shared state, and one of them was free.

That is the takeaway: a pull request is a whole environment, and a reviewer can
click a link instead of running your branch locally.

## 7. Teardown

Close or merge the pull request on GitHub. Return to the canvas.

Within a few seconds the `pr-<n>` environment disappears from the picker, and
with it the database, the cache and the bucket. Nothing to clean up and nothing
still billing.

End there.

## If it breaks

A red Bucket pill, or "Add photo" failing silently.
The bucket credentials are per environment, and a brand-new preview environment
takes a few seconds longer to hand them out than the API takes to boot. Redeploy
`api` in that environment and it picks them up. If it is production that is red,
you have a real problem — skip step 5 and go straight to the pull request,
which is the part the talk is about.

An empty tree list in production.
The seed did not run, or ran against the wrong environment. Do not debug it on
stage. Add two trees by hand through the form — it takes twenty seconds and the
demo works exactly the same.

The frontend says it cannot reach the API.
Almost always `NEXT_PUBLIC_API_URL`. It is baked into the frontend at build
time, not read when the page loads, so if it was set or changed after the last
build, `web` needs a redeploy. Check the footer of the page: it prints the API
URL it is actually using. If that line is wrong or empty, redeploy `web`.

The preview environment never appears.
Check the project settings still have PR environments enabled, and that the pull
request is against `main`. A pull request from a fork will not create one.

The build fails in the preview environment.
Open the build log and read the first error, out loud, without fixing it. A
failing preview is a fine outcome to show — that is the environment doing its
job before the change reached production. Then move to the teardown.
