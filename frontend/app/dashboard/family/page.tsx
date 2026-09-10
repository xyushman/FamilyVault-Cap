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

// Safe, hardcoded colors (not theme CSS vars, which don't render reliably
// in this project's setup) — clean slate/blue palette.
const generationStyle: Record<number, { background: string; border: string; color: string }> = {
  1: { background: "#e0f2fe", border: "#0284c7", color: "#0c4a6e" },
  2: { background: "#f1f5f9", border: "#64748b", color: "#1e293b" },
  3: { background: "#f0fdf4", border: "#16a34a", color: "#14532d" },
};

// Display-only name mapping — swaps the mock contract's placeholder names
// for Indian family names on screen. The underlying contract data
// (IDs, structure) is untouched so it still matches the shared API schema.
const displayNameMap: Record<string, string> = {
  "Arthur Vance": "Ramesh Sharma",
  "Eleanor Vance": "Kamla Sharma",
  "David Vance": "Rajesh Sharma",
  "Sarah Vance": "Anjali Sharma",
  "Michael Vance": "Suresh Sharma",
  "Clara Vance": "Meena Sharma",
  "Robert Vance": "Vikram Sharma",
  "Lucas Vance": "Aarav Sharma",
  "Sophia Vance": "Ananya Sharma",
  "Emma Vance": "Diya Sharma",
};

function buildNodes(rawNodes: RawTreeNode[]): Node[] {
  return rawNodes.map((n) => {
    const gen = generationStyle[n.data.generation] ?? generationStyle[2];
    return {
      id: n.id,
      position: n.position,
      data: { label: displayNameMap[n.data.full_name] ?? n.data.full_name },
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
    type: e.type,
    animated: e.animated ?? false,
    style: { stroke: "#64748b", strokeWidth: 2 },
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
        <h1 className="text-xl font-semibold">Sharma Family</h1>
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