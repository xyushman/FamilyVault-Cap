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
  position: {
    x: number;
    y: number;
  };
};

type RawTreeEdge = {
  id: string;
  source: string;
  target: string;
  label: string;
  type: string;
  animated?: boolean;
};

/* -------------------------------------------------------------------------- */
/* Node styling                                                               */
/* -------------------------------------------------------------------------- */

const baseNodeStyle = {
  minWidth: 165,
  padding: "12px 16px",
  borderRadius: 12,

  fontFamily: "system-ui, sans-serif",
  fontSize: 13,
  fontWeight: 500,

  textAlign: "center" as const,

  background: "var(--card)",
  color: "var(--foreground)",

  border: "1px solid var(--border)",

  boxShadow:
    "0 2px 8px color-mix(in srgb, var(--foreground) 8%, transparent)",
};

/*
 * Generation styling intentionally uses FamilyVault theme variables.
 * No fixed colors are introduced here.
 */
const generationStyle: Record<
  number,
  {
    background: string;
    border: string;
  }
> = {
  1: {
    background: "var(--card)",
    border: "2px solid var(--primary)",
  },

  2: {
    background: "var(--card)",
    border: "1px solid var(--border)",
  },

  3: {
    background: "var(--muted)",
    border: "1px solid var(--border)",
  },
};

/* -------------------------------------------------------------------------- */
/* Convert contract nodes to React Flow nodes                                 */
/* -------------------------------------------------------------------------- */

function buildNodes(rawNodes: RawTreeNode[]): Node[] {
  return rawNodes.map((node) => {
    const generation =
      generationStyle[node.data.generation] ?? generationStyle[2];

    return {
<<<<<<< HEAD
      id: node.id,

      position: node.position,

      data: {
        label: node.data.full_name,
      },

=======
      id: n.id,
      position: n.position,
      data: { label: n.data.full_name },
>>>>>>> origin/develop
      style: {
        ...baseNodeStyle,

        background: generation.background,
        border: generation.border,
      },
    };
  });
}

/* -------------------------------------------------------------------------- */
/* Convert contract edges to React Flow edges                                  */
/* -------------------------------------------------------------------------- */

function buildEdges(rawEdges: RawTreeEdge[]): Edge[] {
  return rawEdges.map((edge) => ({
    id: edge.id,

    source: edge.source,
    target: edge.target,

    /*
     * The current contract uses smoothstep edges.
     * We explicitly use the supported React Flow edge type.
     */
    type: "smoothstep",

    animated: edge.animated ?? false,

    /*
     * Keep the relationship label from the API contract.
     */
    label: edge.label,

    style: {
      stroke: "var(--muted-foreground)",
      strokeWidth: 1.8,
    },

    labelStyle: {
      fill: "var(--muted-foreground)",
      fontSize: 10,
      fontWeight: 500,
    },

    labelBgStyle: {
      fill: "var(--card)",
      fillOpacity: 0.95,
    },

    labelBgPadding: [5, 3] as [number, number],

    labelBgBorderRadius: 5,
  }));
}

/* -------------------------------------------------------------------------- */
/* Family Tree Page                                                           */
/* -------------------------------------------------------------------------- */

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
<<<<<<< HEAD
    <div className="flex h-[calc(100vh-6rem)] w-full flex-col gap-4">
      {/* ------------------------------------------------------------------ */}
      {/* Header                                                             */}
      {/* ------------------------------------------------------------------ */}

      <div className="shrink-0">
        <h1 className="text-xl font-semibold tracking-tight">
          Family Tree
        </h1>

        <p className="mt-1 text-sm text-muted-foreground">
          Three-generation family relationship graph
        </p>
=======
    <div className="flex h-[calc(100vh-6rem)] w-full flex-col gap-2">
      <div>
        <h1 className="text-xl font-semibold">{treeData.clan_name ?? "Vance Ancestral Clan"}</h1>
>>>>>>> origin/develop
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* React Flow Canvas                                                   */}
      {/* ------------------------------------------------------------------ */}

      <div
        className="
          min-h-0
          flex-1
          overflow-hidden
          rounded-xl
          border
          border-border
          bg-background
          shadow-sm
        "
      >
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          fitView
          fitViewOptions={{
            padding: 0.2,
          }}
          minZoom={0.2}
          maxZoom={2}
          nodesDraggable
          nodesConnectable={false}
          elementsSelectable
          defaultEdgeOptions={{
            type: "smoothstep",

            style: {
              stroke: "var(--muted-foreground)",
              strokeWidth: 1.8,
            },
          }}
        >
          {/* Subtle themed grid */}
          <Background
            color="var(--border)"
            gap={24}
            size={1}
          />

          {/* Zoom / pan controls */}
          <Controls />

          {/* Overview map */}
          <MiniMap
            nodeColor="var(--muted-foreground)"
            maskColor="var(--background)"
          />
        </ReactFlow>
      </div>
    </div>
  );
}