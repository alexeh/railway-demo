export type Tree = {
  id: string;
  species: string;
  speciesCommonName: string;
  plantedAt: string;
  latitude: number;
  longitude: number;
  notes: string | null;
  photoKey: string | null;
  photoUrl: string | null;
  createdAt: string;
  plot: string;
  plotAreaHa: number;
  project: string;
  organisation: string;
  farmer: string | null;
  measurementCount: number;
  latestHeightCm: number | null;
  latestHealth: string | null;
};

export type Health = {
  ok: boolean;
  db: boolean;
  redis: boolean;
  bucket: boolean;
  environment: string;
};

export type TreeList = {
  trees: Tree[];
  cached: boolean;
  ms: number;
};

export type NewTree = {
  species: string;
  plantedAt: string;
  latitude: number;
  longitude: number;
  notes?: string;
};

export class ApiError extends Error {}

async function request<T>(base: string, path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${base}${path}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
      ...init,
    });
  } catch {
    throw new ApiError(`Cannot reach the API at ${base}`);
  }

  const body = await response.text();
  let parsed: unknown = null;
  if (body) {
    try {
      parsed = JSON.parse(body);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const message =
      parsed && typeof parsed === 'object' && typeof (parsed as { error?: unknown }).error === 'string'
        ? (parsed as { error: string }).error
        : `${response.status} ${response.statusText}`;
    throw new ApiError(message);
  }

  return parsed as T;
}

export function getHealth(base: string) {
  return request<Health>(base, '/health');
}

export function getTrees(base: string) {
  return request<TreeList>(base, '/trees');
}

export function createTree(base: string, tree: NewTree) {
  return request<{ tree: Tree }>(base, '/trees', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(tree),
  });
}

export function uploadPhoto(base: string, id: string, file: File) {
  const form = new FormData();
  form.append('file', file);
  return request<{ tree: Tree }>(base, `/trees/${id}/photo`, { method: 'POST', body: form });
}
