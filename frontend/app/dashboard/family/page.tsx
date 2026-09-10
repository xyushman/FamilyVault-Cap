"use client";

import { useMemo } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  useNodesState,
  useEdgesState,
  type Node,
  type Edge,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import treeData from "@/contracts/graph-tree-response.json";

type FamilyMemberData = {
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
  type: string;
  data: FamilyMemberData;
  position: { x: number; y: number };
};

type RawTreeEdge = {
  id: string;
  source: string;
  target: string;
  label: string;
  type: string;
  animated?: boolean;
};

const baseNodeStyle = {
  borderRadius: 8,
  padding: "10px 14px",
  fontSize: 13,
  fontWeight: 500,
  fontFamily: "system-ui, sans-serif",
  minWidth: 150,
  textAlign: "center" as const,
};

const generationStyle: Record<number, { background: string; border: string; color: string }> = {
  1: { background: "#fef3c7", border: "#d97706", color: "#78350f" },
  2: { background: "#e5e7eb", border: "#6b7280", color: "#111827" },
  3: { background: "#dbeafe", border: "#3b82f6", color: "#1e3a8a" },
};

function buildNodes(rawNodes: RawTreeNode[]): Node[] {
  return rawNodes.map((n) => {
    const gen = generationStyle[n.data.generation] ?? generationStyle[2];
    return {
      id: n.id,
      position: n.position,
      data: {
        label: `${n.data.full_name}${
          n.data.relation_to_head === "HEAD" ? " (Clan Head)" : ""
        }`,
      },
      style: {
        ...baseNodeStyle,
        background: gen.background,
        border: `1.5px solid ${gen.border}`,
        color: gen.color,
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
    type: e.type,
    animated: e.animated ?? false,
    style: { stroke: "#9ca3af" },
    labelStyle: { fontSize: 10, fill: "#6b7280" },
    labelBgStyle: { fill: "#ffffff", fillOpacity: 0.8 },
  }));
}

export default function FamilyTreePage() {
  const initialNodes = useMemo(
    () => buildNodes(treeData.nodes as RawTreeNode[]),
    []
  );
  const initialEdges = useMemo(
    () => buildEdges(treeData.edges as RawTreeEdge[]),
    []
  );

  const [nodes, , onNodesChange] = useNodesState(initialNodes);
  const [edges, , onEdgesChange] = useEdgesState(initialEdges);

  return (
    <div className="flex h-[calc(100vh-6rem)] w-full flex-col gap-2">
      <div>
        <h1 className="text-xl font-semibold">{treeData.clan_name}</h1>
        <p className="text-sm text-muted-foreground">
          {treeData.nodes.length} members across 3 generations
        </p>
      </div>
      <div className="flex-1 rounded-lg border">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          fitView
          minZoom={0.2}
          maxZoom={2}
        >
          <Background />
          <Controls />
          <MiniMap />
        </ReactFlow>
      </div>
    </div>
  );
}