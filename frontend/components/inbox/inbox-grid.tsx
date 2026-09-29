"use client";

import React from "react";
import type { InboxItem } from "@/lib/media-inbox";
import type { FamilyMember } from "@/lib/nuclear-family";

const ROLE_LABELS: Record<string, string> = {
    ADMIN: "Admin",
    MEMBER: "Member",
    CHILD: "Child",
    VIEWER: "Viewer",
};

const RELATION_LABELS: Record<string, string> = {
    HEAD: "Head of family",
    SPOUSE: "Spouse of the family head",
    CHILD: "Child of the family head",
    EXTENDED: "Extended family",
};

// TODO: read the household name from the household API.
const HOUSEHOLD_NAME = "David & Sarah Household";

export function InboxGrid({
    initialItems,
    members,
}: {
    initialItems: InboxItem[];
    members: FamilyMember[];
}) {
    const [items, setItems] = React.useState(initialItems);
    const [profileItemId, setProfileItemId] = React.useState<string | null>(null);

    const pendingCount = items.filter((i) => i.status === "pending").length;

    // close the profile popup with the Escape key
    React.useEffect(() => {
        function onKeyDown(e: KeyboardEvent) {
            if (e.key === "Escape") setProfileItemId(null);
        }
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, []);

    function decide(mediaId: string, status: "accepted" | "rejected") {
        // TODO: send the decision to the backend once the endpoint exists.
        // For now it only updates local state, like Add Member / Add Pet.
        setItems((prev) =>
            prev.map((i) => (i.mediaId === mediaId ? { ...i, status } : i)),
        );
    }

    function findMember(personId: string) {
        return members.find((m) => m.id === personId);
    }

    const profileItem = items.find((i) => i.mediaId === profileItemId);
    const profileMember = profileItem
        ? findMember(profileItem.uploadedBy)
        : undefined;

    if (items.length === 0) {
        return (
            <p className="text-sm text-muted-foreground">
                No media is waiting for review.
            </p>
        );
    }

    return (
        <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
                {pendingCount} waiting for review
            </p>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((item) => {
                    const member = findMember(item.uploadedBy);
                    const contributor = member
                        ? member.fullName
                        : item.uploadedByName || "Unknown member";
                    const isImage = item.mediaType === "image";

                    const tag = (
                        <>
                            <span className="text-sm font-medium text-foreground">
                                Contributed by {contributor}
                            </span>
                            {item.kinship ? (
                                <span className="rounded-md border border-border px-2 py-0.5 text-xs text-muted-foreground">
                                    {item.kinship}
                                </span>
                            ) : null}
                        </>
                    );

                    return (
                        <div
                            key={item.mediaId}
                            className="rounded-md border border-border p-4 space-y-3"
                        >
                            <div className="aspect-video rounded-md bg-muted flex items-center justify-center overflow-hidden">
                                {isImage && item.thumbnailUrl ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                        src={item.thumbnailUrl}
                                        alt={`Uploaded by ${contributor}`}
                                        className="h-full w-full object-cover"
                                    />
                                ) : (
                                    <span className="text-sm text-muted-foreground">
                                        {isImage ? "No preview" : item.mediaType}
                                    </span>
                                )}
                            </div>

                            <div className="space-y-1">
                                {member ? (
                                    <button
                                        onClick={() => setProfileItemId(item.mediaId)}
                                        aria-label={`View profile of ${contributor}`}
                                        className="flex flex-wrap items-center gap-2 text-left hover:underline"
                                    >
                                        {tag}
                                    </button>
                                ) : (
                                    <div className="flex flex-wrap items-center gap-2">{tag}</div>
                                )}
                                <p className="text-sm text-muted-foreground">
                                    {item.uploadedAt ? item.uploadedAt.slice(0, 10) : "Date unknown"}
                                    {item.pendingFaces > 0
                                        ? `, ${item.pendingFaces} ${item.pendingFaces === 1 ? "face" : "faces"} to confirm`
                                        : ""}
                                </p>
                            </div>

                            {item.status === "pending" ? (
                                <div className="flex gap-3">
                                    <button
                                        onClick={() => decide(item.mediaId, "accepted")}
                                        className="rounded-md border px-3 py-2 text-sm border-foreground bg-foreground text-background"
                                    >
                                        Accept
                                    </button>
                                    <button
                                        onClick={() => decide(item.mediaId, "rejected")}
                                        className="rounded-md border px-3 py-2 text-sm border-border hover:bg-muted"
                                    >
                                        Reject
                                    </button>
                                </div>
                            ) : (
                                <p className="text-sm text-muted-foreground">
                                    {item.status === "accepted" ? "Accepted" : "Rejected"}
                                </p>
                            )}
                        </div>
                    );
                })}
            </div>

            {profileItem && profileMember ? (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
                    onClick={() => setProfileItemId(null)}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-label={`Profile of ${profileMember.fullName}`}
                        className="w-full max-w-sm rounded-md border border-border bg-background p-6 space-y-4"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center gap-3">
                            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted text-sm font-medium text-foreground">
                                {profileMember.initials}
                            </div>
                            <div>
                                <p className="text-base font-semibold text-foreground">
                                    {profileMember.fullName}
                                </p>
                                <p className="text-sm text-muted-foreground">
                                    {RELATION_LABELS[profileMember.relationToHead] ??
                                        profileMember.relationToHead}
                                </p>
                            </div>
                        </div>

                        <dl className="space-y-2 text-sm">
                            <div>
                                <dt className="text-muted-foreground">Household</dt>
                                <dd className="text-foreground">{HOUSEHOLD_NAME}</dd>
                            </div>
                            <div>
                                <dt className="text-muted-foreground">Access role</dt>
                                <dd className="text-foreground">
                                    {ROLE_LABELS[profileMember.role] ?? profileMember.role}
                                </dd>
                            </div>
                            {profileItem.kinship ? (
                                <div>
                                    <dt className="text-muted-foreground">Related to you as</dt>
                                    <dd className="text-foreground">{profileItem.kinship}</dd>
                                </div>
                            ) : null}
                            <div>
                                <dt className="text-muted-foreground">Bio</dt>
                                <dd className="text-foreground">No bio added yet.</dd>
                            </div>
                        </dl>

                        <button
                            autoFocus
                            onClick={() => setProfileItemId(null)}
                            className="rounded-md border px-3 py-2 text-sm border-border hover:bg-muted"
                        >
                            Close
                        </button>
                    </div>
                </div>
            ) : null}
        </div>
    );
}