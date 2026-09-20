"use client";

export const dynamic = "force-dynamic";

import { useEffect, useState, useMemo, useCallback } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  useNodesState,
  useEdgesState,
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

  return (
    <div
      style={{
        backgroundColor: theme.bg,
        borderWidth: isHead ? "2.5px" : "1.5px",
        borderColor: isHead ? "#d97706" : theme.border,
        boxShadow: isHead
          ? "0 4px 12px -2px rgba(217, 119, 6, 0.25)"
          : "0 2px 6px -1px rgba(0, 0, 0, 0.08)",
      }}
      className="relative flex min-w-[190px] flex-col rounded-xl px-4 py-3 font-sans transition-all hover:scale-[1.02]"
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
            ★ Clan Head
          </span>
        ) : (
          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">
            {data.relation_to_head}
          </span>
        )}
      </div>

      <div className="text-sm font-bold tracking-tight text-slate-900">
        {data.full_name}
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
  return rawNodes.map((n) => ({
    id: n.id,
    type: "familyMember",
    position: n.position,
    data: n.data,
  }));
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

export default function FamilyTreePage() {
  const [clanName, setClanName] = useState<string>("Vance Ancestral Clan");
  const [dataSource, setDataSource] = useState<"live" | "mock">("mock");
  const [loading, setLoading] = useState<boolean>(true);

  const [nodes, setNodes, onNodesChange] = useNodesState<Node<FamilyMemberData>>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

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

  return (
    <div className="flex h-[calc(100vh-6rem)] w-full flex-col gap-2">
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-3">
          <h1 className="text-xl font-semibold text-slate-900">{clanName}</h1>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${
              dataSource === "live"
                ? "bg-emerald-100 text-emerald-800"
                : "bg-amber-100 text-amber-800"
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

        <button
          onClick={loadTreeData}
          disabled={loading}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50"
        >
          {loading ? "Refreshing..." : "↻ Refresh Graph"}
        </button>
      </div>

      <div className="relative flex-1 rounded-lg border border-slate-200 bg-slate-50/50 shadow-inner">
        {loading ? (
          <div className="flex h-full w-full items-center justify-center">
            <div className="flex flex-col items-center gap-2">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-300 border-t-slate-800" />
              <p className="text-xs text-slate-500">Loading family graph...</p>
            </div>
          </div>
        ) : (
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            fitView
            minZoom={0.2}
            maxZoom={2}
          >
            <Background color="#cbd5e1" gap={16} />
            <Controls />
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
