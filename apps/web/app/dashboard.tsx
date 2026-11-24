'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  ApiError,
  getHealth,
  getTrees,
  searchTrees,
  uploadPhoto,
  type Health,
  type Tree,
  type TreeList,
  type TreeSearch,
} from './api';

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Something went wrong';
}

function EnvironmentBadge({ environment }: { environment: string | null }) {
  if (!environment) {
    return (
      <span className="rounded-full bg-neutral-300 px-6 py-3 text-2xl font-bold tracking-tight text-neutral-700">
        unknown
      </span>
    );
  }

  const isProduction = environment === 'production';
  const isLocal = environment === 'local';
  const tone = isProduction
    ? 'bg-neutral-900 text-white'
    : isLocal
      ? 'bg-sky-600 text-white'
      : 'bg-emerald-400 text-emerald-950 ring-4 ring-emerald-200 badge-pulse';

  return (
    <span
      className={`inline-flex items-center gap-3 rounded-full px-7 py-3 text-3xl font-extrabold tracking-tight tabular-nums ${tone}`}
    >
      <span
        className={`size-3 rounded-full ${isProduction || isLocal ? 'bg-white/80' : 'bg-emerald-900'}`}
      />
      {environment}
    </span>
  );
}

function DependencyPill({ label, ok }: { label: string; ok: boolean | null }) {
  const state = ok === null ? 'unknown' : ok ? 'up' : 'down';
  const tone =
    state === 'up'
      ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
      : state === 'down'
        ? 'border-red-600 bg-red-50 text-red-900'
        : 'border-neutral-400 bg-neutral-100 text-neutral-600';

  return (
    <div
      className={`flex items-center gap-3 rounded-xl border-2 px-5 py-3 text-xl font-semibold ${tone}`}
    >
      <span aria-hidden className="text-2xl leading-none">
        {state === 'up' ? '✔' : state === 'down' ? '✖' : '–'}
      </span>
      <span>{label}</span>
    </div>
  );
}

function CacheIndicator({
  search,
  searching,
}: {
  search: TreeSearch | null;
  searching: boolean;
}) {
  if (searching) {
    return (
      <div className="rounded-2xl border-2 border-neutral-300 bg-neutral-100 px-6 py-4">
        <div className="text-3xl font-black tracking-tight text-neutral-500">SEARCHING</div>
        <div className="text-lg font-medium text-neutral-500">asking the API</div>
      </div>
    );
  }

  if (!search) {
    return (
      <div className="rounded-2xl border-2 border-neutral-300 bg-neutral-100 px-6 py-4">
        <div className="text-3xl font-black tracking-tight text-neutral-500">NO SEARCH YET</div>
        <div className="text-lg font-medium text-neutral-500">run one to warm the cache</div>
      </div>
    );
  }

  const tone = search.cached
    ? 'border-emerald-600 bg-emerald-100 text-emerald-950'
    : 'border-amber-600 bg-amber-100 text-amber-950';

  return (
    <div className={`rounded-2xl border-2 px-6 py-4 ${tone}`}>
      <div className="text-3xl font-black tracking-tight">
        {search.cached ? 'CACHE HIT' : 'CACHE MISS'}
      </div>
      <div className="font-mono text-2xl font-bold tabular-nums">{search.ms} ms</div>
    </div>
  );
}

function HealthTag({ health }: { health: string }) {
  const tone =
    health === 'healthy'
      ? 'bg-emerald-100 text-emerald-900'
      : health === 'stressed'
        ? 'bg-amber-100 text-amber-900'
        : 'bg-red-100 text-red-900';

  return (
    <span className={`rounded-lg px-3 py-1 text-base font-bold ${tone}`}>{health}</span>
  );
}

function TreeCard({
  tree,
  onUpload,
  uploading,
  version,
}: {
  tree: Tree;
  onUpload: (id: string, file: File) => void;
  uploading: boolean;
  version: number;
}) {
  const photoSrc = tree.photoUrl
    ? `${tree.photoUrl}${tree.photoUrl.includes('?') ? '&' : '?'}v=${version}`
    : null;

  return (
    <article className="flex flex-col overflow-hidden rounded-2xl border-2 border-neutral-900/10 bg-white shadow-sm">
      <div className="flex aspect-[4/3] items-center justify-center bg-neutral-100">
        {photoSrc ? (
          <img
            src={photoSrc}
            alt={tree.species}
            className="size-full object-cover"
            loading="lazy"
          />
        ) : (
          <span className="text-xl font-semibold text-neutral-400">No photo yet</span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-3 p-6">
        <div>
          <h3 className="text-2xl font-bold tracking-tight">{tree.species}</h3>
          <p className="text-lg text-neutral-500">{tree.speciesCommonName}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-lg bg-neutral-900 px-3 py-1 font-mono text-base font-bold text-white">
            {tree.plot}
          </span>
          <span className="text-base text-neutral-600">{tree.project}</span>
          {tree.latestHealth ? <HealthTag health={tree.latestHealth} /> : null}
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-lg">
          <dt className="font-semibold text-neutral-600">Planted</dt>
          <dd className="font-mono tabular-nums">{tree.plantedAt}</dd>
          <dt className="font-semibold text-neutral-600">Where</dt>
          <dd className="font-mono tabular-nums">
            {tree.latitude.toFixed(4)}, {tree.longitude.toFixed(4)}
          </dd>
          <dt className="font-semibold text-neutral-600">Tended by</dt>
          <dd>{tree.farmer ?? 'Unassigned'}</dd>
          <dt className="font-semibold text-neutral-600">Measured</dt>
          <dd className="font-mono tabular-nums">
            {tree.measurementCount}
            {tree.latestHeightCm === null ? '' : ` · ${tree.latestHeightCm} cm`}
          </dd>
        </dl>
        {tree.notes ? <p className="text-lg leading-snug">{tree.notes}</p> : null}

        <label className="mt-auto inline-flex cursor-pointer items-center justify-center rounded-xl border-2 border-neutral-900 bg-white px-4 py-3 text-lg font-bold hover:bg-neutral-900 hover:text-white">
          {uploading ? 'Uploading…' : tree.photoUrl ? 'Replace photo' : 'Add photo'}
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            disabled={uploading}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) onUpload(tree.id, file);
            }}
          />
        </label>
      </div>
    </article>
  );
}

export default function Dashboard({ apiBase }: { apiBase: string }) {
  const [health, setHealth] = useState<Health | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [list, setList] = useState<TreeList | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [search, setSearch] = useState<TreeSearch | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [photoVersions, setPhotoVersions] = useState<Record<string, number>>({});

  const load = useCallback(async () => {
    setLoading(true);
    const [healthResult, listResult] = await Promise.allSettled([
      getHealth(apiBase),
      getTrees(apiBase),
    ]);

    if (healthResult.status === 'fulfilled') {
      setHealth(healthResult.value);
      setHealthError(null);
    } else {
      setHealth(null);
      setHealthError(errorMessage(healthResult.reason));
    }

    if (listResult.status === 'fulfilled') {
      setList(listResult.value);
      setListError(null);
    } else {
      setListError(errorMessage(listResult.reason));
    }

    setLoading(false);
  }, [apiBase]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const query = String(data.get('q') ?? '').trim();
    if (query.length === 0) return;

    setSearching(true);
    setSearchError(null);
    try {
      setSearch(await searchTrees(apiBase, query));
    } catch (error) {
      setSearch(null);
      setSearchError(errorMessage(error));
    } finally {
      setSearching(false);
    }
  }

  function clearSearch() {
    setSearch(null);
    setSearchError(null);
  }

  async function handleUpload(id: string, file: File) {
    setUploadingId(id);
    setListError(null);
    try {
      await uploadPhoto(apiBase, id, file);
      setPhotoVersions((current) => ({ ...current, [id]: Date.now() }));
      await load();
    } catch (error) {
      setListError(errorMessage(error));
    } finally {
      setUploadingId(null);
    }
  }

  const shown = search ? search.trees : (list?.trees ?? []);
  const offline = healthError !== null && listError !== null;
  const fieldClass =
    'w-full rounded-xl border-2 border-neutral-900/20 bg-white px-4 py-3 text-lg focus:border-neutral-900 focus:outline-none';
  const labelClass = 'block text-base font-bold uppercase tracking-wide text-neutral-600';

  return (
    <div className="mx-auto flex min-h-screen max-w-7xl flex-col gap-8 px-6 py-8">
      <header className="flex flex-wrap items-center justify-between gap-6 border-b-4 border-neutral-900 pb-6">
        <div>
          <h1 className="text-5xl font-black tracking-tight">Tree Registry</h1>
          <p className="mt-1 text-xl text-neutral-600">Postgres, Redis and a bucket, live.</p>
        </div>
        <div className="text-right">
          <div className={labelClass}>Environment</div>
          <div className="mt-2">
            <EnvironmentBadge environment={health?.environment ?? null} />
          </div>
        </div>
      </header>

      {offline ? (
        <div className="rounded-2xl border-2 border-red-600 bg-red-50 px-6 py-5 text-xl font-semibold text-red-900">
          The API is not answering. {healthError}
        </div>
      ) : null}

      <section className="flex flex-wrap items-center gap-4">
        <DependencyPill label="Database" ok={health ? health.db : null} />
        <DependencyPill label="Redis" ok={health ? health.redis : null} />
        <DependencyPill label="Bucket" ok={health ? health.bucket : null} />
      </section>

      <div className="grid gap-8 lg:grid-cols-[1fr_22rem]">
        <section className="flex flex-col gap-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h2 className="text-3xl font-black tracking-tight">
              {search ? (
                <>
                  Results for <span className="font-mono">“{search.query}”</span> ({shown.length})
                </>
              ) : (
                `Trees${list ? ` (${list.trees.length})` : ''}`
              )}
            </h2>
            <div className="flex items-center gap-4">
              <CacheIndicator search={search} searching={searching} />
              <button
                type="button"
                onClick={() => (search ? clearSearch() : void load())}
                disabled={loading || searching}
                className="rounded-2xl bg-neutral-900 px-8 py-5 text-2xl font-black tracking-tight text-white hover:bg-neutral-700 disabled:opacity-50"
              >
                {search ? 'Clear search' : loading ? 'Refreshing…' : 'Refresh'}
              </button>
            </div>
          </div>

          {listError && !offline ? (
            <div className="rounded-2xl border-2 border-red-600 bg-red-50 px-6 py-5 text-xl font-semibold text-red-900">
              Could not load trees. {listError}
            </div>
          ) : null}

          {(search || list) && shown.length === 0 ? (
            <p className="rounded-2xl border-2 border-dashed border-neutral-400 px-6 py-10 text-center text-xl text-neutral-600">
              {search ? `Nothing matches “${search.query}”.` : 'No trees yet.'}
            </p>
          ) : null}

          <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
            {shown.map((tree) => (
              <TreeCard
                key={tree.id}
                tree={tree}
                onUpload={handleUpload}
                uploading={uploadingId === tree.id}
                version={photoVersions[tree.id] ?? 0}
              />
            ))}
          </div>
        </section>

        <aside className="h-fit rounded-2xl border-2 border-neutral-900/10 bg-white p-6 shadow-sm">
          <h2 className="text-2xl font-black tracking-tight">Search trees</h2>
          <p className="mt-2 text-lg text-neutral-600">
            Every distinct query is cached in Redis for 30 seconds. Run the same one twice.
          </p>
          <form onSubmit={handleSearch} className="mt-5 flex flex-col gap-4">
            <div>
              <label className={labelClass} htmlFor="q">
                Query
              </label>
              <input
                id="q"
                name="q"
                required
                autoComplete="off"
                placeholder="Grevillea, KRT-02, Meru…"
                className={fieldClass}
              />
              <p className="mt-2 text-base text-neutral-500">
                Matches species, common name, plot, project, organisation or farmer.
              </p>
            </div>

            {searchError ? (
              <p className="rounded-xl border-2 border-red-600 bg-red-50 px-4 py-3 text-lg font-semibold text-red-900">
                {searchError}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={searching}
              className="rounded-xl bg-emerald-600 px-6 py-4 text-xl font-black text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {searching ? 'Searching…' : 'Search'}
            </button>

            {search ? (
              <button
                type="button"
                onClick={clearSearch}
                className="rounded-xl border-2 border-neutral-900/20 px-6 py-3 text-lg font-bold text-neutral-700 hover:bg-neutral-100"
              >
                Clear
              </button>
            ) : null}
          </form>
        </aside>
      </div>

      <footer className="mt-auto border-t-2 border-neutral-900/15 pt-5 text-lg text-neutral-600">
        Talking to <span className="font-mono font-semibold text-neutral-900">{apiBase}</span>
      </footer>
    </div>
  );
}
