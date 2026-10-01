// Media inbox data layer. Mirrors the pattern in nuclear-family.ts: try the
// live services first, fall back to mock data if they are unreachable.
//
// Inbox contract: contracts/media-match-response.json -> inbox_payload
//   GET /api/v1/biometrics/inbox -> { pending_items: [...] }
// The contract lists thumbnail_url / uploaded_by / uploaded_at /
// pending_faces_count, but biometrics/main.py currently returns
// media_id / r2_url / media_type / faces. normalizeItem() accepts both.
//
// Kinship: GET /api/graph/kinship?person_a=&person_b= (graph-service)
// returns { pathLength, label }. Today `label` is generic, for example
// "parent/child (1 gen)". Cultural terms (Chacha, Bua, Mama) are planned
// for the same endpoint, so the pill just shows whatever `label` says.
//
// Triage: PATCH /api/v1/media/{id}/triage (Core Backend, Sprint 4 D2).
// With no backend URL configured, triage runs in mock mode and always succeeds.

export type InboxStatus = "pending" | "accepted" | "rejected";

export type InboxFace = {
    faceId: string;
    bbox: [number, number, number, number]; // x1, y1, x2, y2 in image pixels
    confidence: number; // 0 when there is no match at all
    name: string; // best match or best suggestion, empty if none
    suggested: { personId: string; name: string; confidence: number }[];
};

export type InboxItem = {
    mediaId: string;
    mediaType: string; // "image" | "video" | "audio" | ...
    thumbnailUrl: string; // empty string when there is nothing to show
    uploadedBy: string; // person id of the contributor
    uploadedByName: string; // display fallback when the id is not in the roster
    uploadedAt: string; // ISO timestamp, may be empty
    pendingFaces: number;
    kinship: string; // how the contributor relates to the viewer, empty if unknown
    status: InboxStatus;
    faces: InboxFace[];
};

// Sprint 4 spec: >= 0.85 auto-tags, 0.70 to 0.85 needs a head's decision.
export const AUTO_THRESHOLD = 0.85;
export const INBOX_FLOOR = 0.7;

export function confidenceBand(score: number): "high" | "review" | "low" {
    if (score >= AUTO_THRESHOLD) return "high";
    if (score >= INBOX_FLOOR) return "review";
    return "low";
}

// TODO: replace with the logged-in user's person id once session context is
// wired. Mock viewer is Lucas Vance (seed.py PERSON_IDS 8).
export const VIEWER_ID = "00000000-0000-0000-0000-000000000008";

// Member ids are the seed.py PERSON_IDS UUIDs (David 3, Sarah 4, Robert 7).
// Kinship labels are mock values as seen from the viewer (Lucas).
const mockInbox: InboxItem[] = [
    {
        mediaId: "med_mock_001",
        mediaType: "image",
        thumbnailUrl: "",
        uploadedBy: "00000000-0000-0000-0000-000000000003",
        uploadedByName: "David Vance",
        uploadedAt: "2026-09-06T12:00:00Z",
        pendingFaces: 1,
        kinship: "Father",
        status: "pending",
        faces: [
            {
                faceId: "f1",
                bbox: [100, 50, 220, 170],
                confidence: 0.92,
                name: "David Vance",
                suggested: [],
            },
            {
                faceId: "f2",
                bbox: [300, 80, 410, 190],
                confidence: 0.78,
                name: "Robert Vance",
                suggested: [
                    {
                        personId: "00000000-0000-0000-0000-000000000007",
                        name: "Robert Vance",
                        confidence: 0.78,
                    },
                ],
            },
        ],
    },
    {
        mediaId: "med_mock_002",
        mediaType: "audio",
        thumbnailUrl: "",
        uploadedBy: "00000000-0000-0000-0000-000000000007",
        uploadedByName: "Robert Vance",
        uploadedAt: "2026-09-05T09:30:00Z",
        pendingFaces: 0,
        kinship: "Chacha",
        status: "pending",
        faces: [],
    },
    {
        mediaId: "med_mock_003",
        mediaType: "image",
        thumbnailUrl: "",
        uploadedBy: "00000000-0000-0000-0000-000000000004",
        uploadedByName: "Sarah Vance",
        uploadedAt: "2026-09-04T18:45:00Z",
        pendingFaces: 3,
        kinship: "Mother",
        status: "pending",
        faces: [
            {
                faceId: "f1",
                bbox: [60, 40, 170, 160],
                confidence: 0.88,
                name: "Sarah Vance",
                suggested: [],
            },
            {
                faceId: "f2",
                bbox: [220, 60, 330, 170],
                confidence: 0.76,
                name: "David Vance",
                suggested: [
                    {
                        personId: "00000000-0000-0000-0000-000000000003",
                        name: "David Vance",
                        confidence: 0.76,
                    },
                ],
            },
            {
                faceId: "f3",
                bbox: [380, 90, 480, 190],
                confidence: 0.72,
                name: "Robert Vance",
                suggested: [
                    {
                        personId: "00000000-0000-0000-0000-000000000007",
                        name: "Robert Vance",
                        confidence: 0.72,
                    },
                ],
            },
        ],
    },
];

const BIOMETRICS_URL = process.env.NEXT_PUBLIC_BIOMETRICS_API_URL;
const GRAPH_URL = process.env.NEXT_PUBLIC_GRAPH_API_URL;
// Check the real env var name with: grep -n "process.env" lib/nuclear-family.ts
const BACKEND_URL = process.env.NEXT_PUBLIC_API_URL;

// Turns the raw faces array from the service into InboxFace objects.
// A face with a match uses that match's confidence; otherwise the top suggestion.
function parseFaces(rawFaces: any): InboxFace[] {
    if (!Array.isArray(rawFaces)) return [];
    return rawFaces.map((f: any) => {
        const suggested = (f.suggested_persons ?? []).map((s: any) => ({
            personId: s.person_id,
            name: s.name ?? "",
            confidence: s.confidence ?? 0,
        }));
        const best = f.match ?? suggested[0];
        return {
            faceId: f.face_id,
            bbox: f.bbox ?? [0, 0, 0, 0],
            confidence: f.match?.confidence ?? suggested[0]?.confidence ?? 0,
            name: best?.name ?? "",
            suggested,
        };
    });
}

// Turns one raw item from the service into an InboxItem.
// Works for both the contract shape and the current live shape.
function normalizeItem(raw: any): InboxItem {
    let faceCount = 0;
    if (typeof raw.pending_faces_count === "number") {
        faceCount = raw.pending_faces_count;
    } else if (Array.isArray(raw.faces)) {
        faceCount = raw.faces.filter((f: any) => f.action_required !== false).length;
    }

    return {
        mediaId: raw.media_id,
        mediaType: raw.media_type ?? "image",
        thumbnailUrl: raw.thumbnail_url ?? raw.r2_url ?? "",
        uploadedBy: raw.uploaded_by ?? "",
        uploadedByName: "",
        uploadedAt: raw.uploaded_at ?? "",
        pendingFaces: faceCount,
        kinship: "",
        status: "pending",
        faces: parseFaces(raw.faces),
    };
}

export async function getInbox(): Promise<InboxItem[]> {
    if (!BIOMETRICS_URL) {
        return mockInbox;
    }
    try {
        const res = await fetch(`${BIOMETRICS_URL}/api/v1/biometrics/inbox`, {
            cache: "no-store",
        });
        if (!res.ok) throw new Error(`getInbox fetch failed: ${res.status}`);
        const data = await res.json();
        return (data.pending_items ?? []).map(normalizeItem);
    } catch (err) {
        console.warn("[media-inbox] getInbox falling back to mock data:", err);
        return mockInbox;
    }
}

// How is `personId` related to the viewer? Returns the graph service label,
// or `fallback` (mock value or empty string) when it cannot be fetched.
export async function getKinshipLabel(
    personId: string,
    fallback: string,
): Promise<string> {
    if (!GRAPH_URL || !personId) {
        return fallback;
    }
    try {
        const res = await fetch(
            `${GRAPH_URL}/api/graph/kinship?person_a=${VIEWER_ID}&person_b=${personId}`,
            { cache: "no-store" },
        );
        if (!res.ok) throw new Error(`getKinshipLabel fetch failed: ${res.status}`);
        const data = await res.json();
        return data.label ?? fallback;
    } catch (err) {
        console.warn("[media-inbox] getKinshipLabel falling back:", err);
        return fallback;
    }
}

// Accept or reject one item. Returns true on success.
// TODO: confirm the body values with Runeet. The spec says APPROVED / REJECTED,
// but backend/app/models/media.py currently has PENDING_INBOX / AUTO_PUBLISHED / REJECTED.
export async function triageMedia(
    mediaId: string,
    status: "accepted" | "rejected",
): Promise<boolean> {
    if (!BACKEND_URL) {
        return true;
    }
    try {
        const res = await fetch(`${BACKEND_URL}/api/v1/media/${mediaId}/triage`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                status: status === "accepted" ? "AUTO_PUBLISHED" : "REJECTED",
            }),
        });
        return res.ok;
    } catch (err) {
        console.warn("[media-inbox] triageMedia failed:", err);
        return false;
    }
}

// Bulk triage. Returns the ids that succeeded so the UI can update just those.
// TODO: swap for one bulk request if Runeet adds a bulk endpoint.
export async function triageBatch(
    mediaIds: string[],
    status: "accepted" | "rejected",
): Promise<string[]> {
    const results = await Promise.allSettled(
        mediaIds.map((id) => triageMedia(id, status)),
    );
    const done: string[] = [];
    results.forEach((r, i) => {
        if (r.status === "fulfilled" && r.value) done.push(mediaIds[i]);
    });
    return done;
}