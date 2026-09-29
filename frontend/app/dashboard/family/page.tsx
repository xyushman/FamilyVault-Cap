"use client";

export const dynamic = "force-dynamic";

import { useEffect, useState, useMemo, useCallback } from "react";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Controls,
  MiniMap,
  useNodesState,
  useEdgesState,
  useReactFlow,
  Handle,
  Position,
  type Node,
  type Edge,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import fallbackTreeData from "@/contracts/graph-tree-response.json";

export type FamilyMemberData = {
  full_name: string;
  role: string;
  relation_to_head: string;
  generation: number;
  gender: "male" | "female";
  birth_date: string;
  is_living: boolean;
  avatar_url: string | null;
  nuclear_household: string;
  blood_group?: string;
  health_alerts?: string[];
  milestones?: string[];
  unlocked_letters?: string[];
  isHighlighted?: boolean;
};

type RawTreeNode = {
  id: string;
  type?: string;
  data: FamilyMemberData;
  position: { x: number; y: number };
};

type RawTreeEdge = {
  id: string;
  source: string;
  target: string;
  label?: string;
  type?: string;
  animated?: boolean;
};

const genColors: Record<number, { bg: string; border: string; text: string; badgeBg: string }> = {
  1: { bg: "#f0fdf4", border: "#16a34a", text: "#14532d", badgeBg: "#dcfce7" },
  2: { bg: "#f8fafc", border: "#64748b", text: "#0f172a", badgeBg: "#e2e8f0" },
  3: { bg: "#f0f9ff", border: "#0284c7", text: "#0c4a6e", badgeBg: "#e0f2fe" },
};

function FamilyMemberNode({ data }: NodeProps<Node<FamilyMemberData>>) {
  const isHead = data.relation_to_head === "HEAD";
  const isAncestor = data.generation === 1;
  const theme = genColors[data.generation] ?? genColors[2];
  const isHighlighted = data.isHighlighted;

  return (
    <div
      style={{
        backgroundColor: theme.bg,
        borderWidth: isHighlighted ? "2.5px" : isHead ? "2.5px" : "1.5px",
        borderColor: isHighlighted ? "#a855f7" : isHead ? "#d97706" : theme.border,
        boxShadow: isHighlighted
          ? "0 0 16px 3px rgba(168, 85, 247, 0.45)"
          : isHead
          ? "0 4px 12px -2px rgba(217, 119, 6, 0.25)"
          : "0 2px 6px -1px rgba(0, 0, 0, 0.08)",
      }}
      className="relative flex min-w-[190px] flex-col rounded-xl px-4 py-3 font-sans transition-all hover:scale-[1.02] cursor-pointer"
    >
      <Handle
        type="target"
        position={Position.Top}
        className="!h-2.5 !w-2.5 !border-2 !border-white !bg-slate-400"
      />

      <div className="mb-2 flex items-center justify-between gap-1.5 text-[10px] font-semibold">
        <span
          style={{ backgroundColor: theme.badgeBg, color: theme.text }}
          className="rounded px-1.5 py-0.5"
        >
          {isAncestor ? "Gen 1 • Ancestor" : `Gen ${data.generation}`}
        </span>

        {isHead ? (
          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-800">
            Clan Head
          </span>
        ) : (
          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">
            {data.relation_to_head}
          </span>
        )}
      </div>

      <div className="flex items-center justify-between">
        <div className="text-sm font-bold tracking-tight text-slate-900">
          {data.full_name}
        </div>
        {data.health_alerts && data.health_alerts.length > 0 && (
          <span
            className="flex h-2.5 w-2.5 rounded-full bg-rose-500 animate-pulse"
            title="Emergency Health Alert Active"
          />
        )}
      </div>

      <div className="mt-2.5 flex items-center justify-between border-t border-slate-200/80 pt-2 text-[11px]">
        <span className="max-w-[110px] truncate text-slate-500" title={data.nuclear_household}>
          {data.nuclear_household}
        </span>
        <div className="flex items-center gap-1">
          <span
            className={`inline-block h-2 w-2 rounded-full ${
              data.is_living ? "bg-emerald-500" : "bg-slate-400"
            }`}
          />
          <span className="text-[10px] text-slate-600 font-medium">
            {data.is_living ? "Living" : "Deceased"}
          </span>
        </div>
      </div>

      <Handle
        type="source"
        position={Position.Bottom}
        className="!h-2.5 !w-2.5 !border-2 !border-white !bg-slate-400"
      />
    </div>
  );
}

function buildNodes(rawNodes: RawTreeNode[]): Node<FamilyMemberData>[] {
  return rawNodes.map((n) => {
    const isEleanor = n.data.full_name?.includes("Eleanor");
    const isArthur = n.data.full_name?.includes("Arthur");
    const isDavid = n.data.full_name?.includes("David");
    const isLucas = n.data.full_name?.includes("Lucas");

    const clinicalAlerts = isEleanor
      ? [
          "Pacemaker Implantation (St. Jude Medical 2021)",
          "Severe Allergy: Penicillin and Sulfa Drugs",
          "AIIMS Cardiology Emergency Hotline: +91-11-26588500",
        ]
      : [];

    const memberMilestones = isArthur
      ? ["Clan Patriarch and Custodian (1985)", "Golden Anniversary Milestone (2022)"]
      : isEleanor
      ? ["Matriarchal Archive Founder (2010)", "Generational Lore Trustee"]
      : isDavid
      ? ["Sprint 3 Milestone Vault Signer", "Vance Labs Engineering Lead"]
      : isLucas
      ? ["Next Generation STEM Scholar (2024)"]
      : ["Generational Vault Contributor"];

    const memberLetters = isArthur
      ? ["To My Grandchildren (Time-Locked: 2028)", "Ancestral Homestead Deed Lore"]
      : isEleanor
      ? ["Family Heritage and Values (Unlocked)", "To the Next Matriarch (Time-Locked: 2030)"]
      : isDavid
      ? ["Letter to Lucas (Unlock: 18th Birthday)"]
      : [];

    return {
      id: n.id,
      type: "familyMember",
      position: n.position,
      data: {
        ...n.data,
        blood_group: n.data.blood_group || (isEleanor ? "A+" : isArthur ? "O+" : isDavid ? "B+" : "O+"),
        health_alerts: n.data.health_alerts || clinicalAlerts,
        milestones: n.data.milestones || memberMilestones,
        unlocked_letters: n.data.unlocked_letters || memberLetters,
      },
    };
  });
}

function buildEdges(rawEdges: RawTreeEdge[]): Edge[] {
  return rawEdges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    label: e.label,
    type: e.type || "smoothstep",
    animated: e.animated ?? false,
    style: { stroke: "#94a3b8", strokeWidth: 2 },
    labelStyle: { fill: "#475569", fontSize: 10, fontWeight: 600 },
  }));
}

function FamilyTreeCanvas() {
  const [clanName, setClanName] = useState<string>("Vance Ancestral Clan");
  const [dataSource, setDataSource] = useState<"live" | "mock">("mock");
  const [loading, setLoading] = useState<boolean>(true);

  const [nodes, setNodes, onNodesChange] = useNodesState<Node<FamilyMemberData>>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedMember, setSelectedMember] = useState<FamilyMemberData | null>(null);
  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([]);

  const { setCenter } = useReactFlow();

  const nodeTypes = useMemo(() => ({ familyMember: FamilyMemberNode }), []);

  const loadTreeData = useCallback(async () => {
    setLoading(true);

    const graphBaseUrl =
      process.env.NEXT_PUBLIC_GRAPH_API_URL || "http://localhost:8001";
    const rootPersonId = "00000000-0000-0000-0000-000000000001";

    try {
      const res = await fetch(`${graphBaseUrl}/api/graph/tree?person_id=${rootPersonId}&max_depth=4`, {
        signal: AbortSignal.timeout(2500),
      });

      if (!res.ok) {
        throw new Error(`Graph API returned status ${res.status}`);
      }

      const json = await res.json();

      if (Array.isArray(json.nodes) && Array.isArray(json.edges) && json.nodes.length > 0) {
        setClanName(json.clan_name || "Vance Ancestral Clan");
        setNodes(buildNodes(json.nodes));
        setEdges(buildEdges(json.edges));
        setDataSource("live");
        setLoading(false);
        return;
      }
    } catch {
      // Fallback to contract mock
    }

    setClanName(fallbackTreeData.clan_name ?? "Vance Ancestral Clan");
    setNodes(buildNodes(fallbackTreeData.nodes as RawTreeNode[]));
    setEdges(buildEdges(fallbackTreeData.edges as RawTreeEdge[]));
    setDataSource("mock");
    setLoading(false);
  }, [setNodes, setEdges]);

  useEffect(() => {
    loadTreeData();
  }, [loadTreeData]);

  const handleSelectMember = (node: Node<FamilyMemberData>) => {
    setCenter(node.position.x + 95, node.position.y + 45, {
      zoom: 1.2,
      duration: 800,
    });
    setSelectedMember(node.data);
    setSearchQuery("");
  };

  const onNodeClick = useCallback((_: React.MouseEvent, node: Node) => {
    const memberData = node.data as FamilyMemberData;
    setSelectedMember(memberData);

    setSelectedNodeIds((prev) => {
      if (prev.length === 0 || prev.length >= 2) return [node.id];
      if (prev.includes(node.id)) return prev;
      return [...prev, node.id];
    });
  }, []);

  const styledEdges = useMemo(() => {
    const isPathActive = selectedNodeIds.length === 2;
    return edges.map((edge) => {
      const isConnected =
        isPathActive &&
        ((edge.source === selectedNodeIds[0] && edge.target === selectedNodeIds[1]) ||
          (edge.source === selectedNodeIds[1] && edge.target === selectedNodeIds[0]));

      return {
        ...edge,
        animated: isConnected,
        style: {
          stroke: isConnected ? "#a855f7" : "#94a3b8",
          strokeWidth: isConnected ? 3.5 : 2,
          opacity: isPathActive && !isConnected ? 0.35 : 1,
          transition: "all 0.3s ease",
        },
      };
    });
  }, [edges, selectedNodeIds]);

  const styledNodes = useMemo(() => {
    return nodes.map((node) => ({
      ...node,
      data: {
        ...node.data,
        isHighlighted: selectedNodeIds.includes(node.id),
      },
    }));
  }, [nodes, selectedNodeIds]);

  return (
    <div className="flex h-[calc(100vh-6rem)] w-full flex-col gap-2">
      {/* Top Header Bar */}
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-3">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {clanName}
          </h1>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${
              dataSource === "live"
                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                dataSource === "live" ? "bg-emerald-500" : "bg-amber-500"
              }`}
            />
            {dataSource === "live" ? "Live Neo4j Graph" : "Contract Mock (Fallback)"}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {selectedNodeIds.length > 0 && (
            <button
              onClick={() => setSelectedNodeIds([])}
              className="rounded-md border border-purple-300 bg-purple-50 px-2.5 py-1.5 text-xs font-medium text-purple-700 hover:bg-purple-100 dark:border-purple-800 dark:bg-purple-950 dark:text-purple-300 dark:hover:bg-purple-900"
            >
              Clear Kinship Selection ({selectedNodeIds.length})
            </button>
          )}

          <button
            onClick={loadTreeData}
            disabled={loading}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            {loading ? "Refreshing..." : "Refresh Graph"}
          </button>
        </div>
      </div>

      {/* Main Canvas Container */}
      <div className="relative flex-1 rounded-lg border border-slate-200 bg-slate-50/50 shadow-inner overflow-hidden dark:border-slate-800 dark:bg-slate-950">
        {/* Search Bar Overlay */}
        <div className="absolute top-3 left-3 z-10 w-72">
          <div className="rounded-lg border border-slate-300 bg-white/95 px-3 py-1.5 shadow-md backdrop-blur dark:border-slate-700 dark:bg-slate-900/95">
            <input
              type="text"
              placeholder="Search Vance Clan member..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-transparent text-xs text-slate-800 placeholder-slate-400 focus:outline-none dark:text-slate-100 dark:placeholder-slate-500"
            />
          </div>

          {searchQuery.trim() && (
            <div className="mt-1 max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900">
              {nodes
                .filter((n) =>
                  n.data.full_name.toLowerCase().includes(searchQuery.toLowerCase())
                )
                .map((n) => (
                  <button
                    key={n.id}
                    onClick={() => handleSelectMember(n)}
                    className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-purple-50 transition-colors border-b border-slate-100 last:border-b-0 dark:border-slate-800 dark:hover:bg-purple-950/40"
                  >
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {n.data.full_name}
                    </span>
                    <span className="text-[10px] text-purple-600 font-medium dark:text-purple-400">
                      Gen {n.data.generation} • {n.data.relation_to_head}
                    </span>
                  </button>
                ))}
            </div>
          )}

          {selectedNodeIds.length === 1 && (
            <div className="mt-1.5 rounded-md bg-purple-50 border border-purple-200 px-2.5 py-1 text-[11px] text-purple-700 shadow-sm dark:border-purple-800 dark:bg-purple-950/80 dark:text-purple-300">
              Select a second member to highlight their direct kinship path.
            </div>
          )}
        </div>

        {/* Member Detail Slide-Out Drawer */}
        {selectedMember && (
          <aside className="absolute top-0 right-0 z-20 h-full w-84 border-l border-slate-200 bg-white/95 p-5 shadow-2xl backdrop-blur flex flex-col justify-between overflow-y-auto dark:border-slate-800 dark:bg-slate-900/95">
            <div>
              <div className="flex items-start justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    {selectedMember.full_name}
                  </h2>
                  <p className="text-xs font-medium text-purple-600 dark:text-purple-400">
                    Gen {selectedMember.generation} • {selectedMember.relation_to_head}
                  </p>
                </div>
                <button
                  onClick={() => setSelectedMember(null)}
                  className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                  aria-label="Close drawer"
                >
                  X
                </button>
              </div>

              <div className="mt-4 space-y-3">
                {/* Emergency Blood Group */}
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-slate-800/60">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block dark:text-slate-400">
                    Blood Group (Emergency)
                  </span>
                  <span className="text-sm font-bold text-rose-600 dark:text-rose-400">
                    {selectedMember.blood_group || "O+"}
                  </span>
                </div>

                {/* Medical Alert Dossier */}
                {selectedMember.health_alerts && selectedMember.health_alerts.length > 0 && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 dark:border-rose-900/60 dark:bg-rose-950/40">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-rose-700 block mb-1 dark:text-rose-300">
                      Medical Alert Dossier
                    </span>
                    <ul className="space-y-1">
                      {selectedMember.health_alerts.map((alert, idx) => (
                        <li key={idx} className="text-xs text-rose-900 leading-snug dark:text-rose-200">
                          - {alert}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Role & Household */}
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-slate-800/60">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block dark:text-slate-400">
                    Role & Household
                  </span>
                  <p className="text-xs font-semibold text-slate-800 mt-0.5 dark:text-slate-200">
                    {selectedMember.role} • {selectedMember.nuclear_household}
                  </p>
                  <p className="text-[11px] text-slate-500 capitalize dark:text-slate-400">
                    {selectedMember.gender} • Born {selectedMember.birth_date}
                  </p>
                </div>

                {/* Personal Milestones */}
                {selectedMember.milestones && selectedMember.milestones.length > 0 && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-slate-800/60">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1 dark:text-slate-400">
                      Personal Milestones
                    </span>
                    <ul className="space-y-1">
                      {selectedMember.milestones.map((m, idx) => (
                        <li key={idx} className="text-xs text-slate-700 dark:text-slate-300">
                          - {m}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Unlocked Time-Capsule Letters */}
                {selectedMember.unlocked_letters && selectedMember.unlocked_letters.length > 0 && (
                  <div className="rounded-lg border border-purple-200 bg-purple-50 p-2.5 dark:border-purple-900/60 dark:bg-purple-950/40">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-purple-700 block mb-1 dark:text-purple-300">
                      Unlocked Time-Capsule Letters
                    </span>
                    <ul className="space-y-1">
                      {selectedMember.unlocked_letters.map((letter, idx) => (
                        <li key={idx} className="text-xs text-purple-900 leading-snug dark:text-purple-200">
                          - {letter}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>

            <button
              onClick={() => setSelectedMember(null)}
              className="mt-4 w-full rounded-md border border-slate-300 bg-white py-1.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Close Details
            </button>
          </aside>
        )}

        {loading ? (
          <div className="flex h-full w-full items-center justify-center">
            <div className="flex flex-col items-center gap-2">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-300 border-t-slate-800 dark:border-slate-700 dark:border-t-slate-200" />
              <p className="text-xs text-slate-500 dark:text-slate-400">Loading family graph...</p>
            </div>
          </div>
        ) : (
          <ReactFlow
            nodes={styledNodes}
            edges={styledEdges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onNodeClick={onNodeClick}
            fitView
            minZoom={0.35}
            maxZoom={2.2}
          >
            <Background color="#94a3b8" gap={16} />
            <Controls
              className="!border-slate-300 !bg-white dark:!border-slate-700 dark:!bg-slate-800 [&>button]:!border-slate-300 [&>button]:!bg-white [&>button]:!fill-slate-700 hover:[&>button]:!bg-slate-100 dark:[&>button]:!border-slate-700 dark:[&>button]:!bg-slate-800 dark:[&>button]:!fill-slate-200 dark:hover:[&>button]:!bg-slate-700"
            />
            <MiniMap
              nodeColor={(node) => {
                const data = node.data as FamilyMemberData;
                if (data?.relation_to_head === "HEAD") return "#d97706";
                if (data?.generation === 1) return "#16a34a";
                if (data?.generation === 3) return "#0284c7";
                return "#64748b";
              }}
              maskColor="rgba(241, 245, 249, 0.7)"
            />
          </ReactFlow>
        )}
      </div>
    </div>
  );
}

export default function FamilyTreePage() {
  return (
    <ReactFlowProvider>
      <FamilyTreeCanvas />
    </ReactFlowProvider>
  );
}
