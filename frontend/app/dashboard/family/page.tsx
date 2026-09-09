"use client";

import { useCallback } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  useNodesState,
  useEdgesState,
  addEdge,
  type Node,
  type Edge,
  type Connection,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

// Placeholder nodes only — no real graph data yet.
// Sprint 2 will swap these for /api/graph/tree (or Riya's mock JSON).
const baseNodeStyle = {
  borderRadius: 8,
  border: "1px solid #d1d5db",
  padding: 10,
  fontSize: 13,
  fontWeight: 500,
  color: "#111827",
  fontFamily: "system-ui, sans-serif",
};

const initialNodes: Node[] = [
  // Paternal grandparents
  {
    id: "pgf",
    position: { x: 50, y: 0 },
    data: { label: "Paternal Grandfather" },
    style: { ...baseNodeStyle, background: "#f3f4f6" },
  },
  {
    id: "pgm",
    position: { x: 250, y: 0 },
    data: { label: "Paternal Grandmother" },
    style: { ...baseNodeStyle, background: "#f3f4f6" },
  },
  // Maternal grandparents
  {
    id: "mgf",
    position: { x: 450, y: 0 },
    data: { label: "Maternal Grandfather" },
    style: { ...baseNodeStyle, background: "#f3f4f6" },
  },
  {
    id: "mgm",
    position: { x: 650, y: 0 },
    data: { label: "Maternal Grandmother" },
    style: { ...baseNodeStyle, background: "#f3f4f6" },
  },
  // Parents
  {
    id: "father",
    position: { x: 150, y: 160 },
    data: { label: "Father" },
    style: { ...baseNodeStyle, background: "#e5e7eb" },
  },
  {
    id: "mother",
    position: { x: 550, y: 160 },
    data: { label: "Mother" },
    style: { ...baseNodeStyle, background: "#e5e7eb" },
  },
  // You
  {
    id: "you",
    position: { x: 350, y: 320 },
    data: { label: "You" },
    style: { ...baseNodeStyle, background: "#dbeafe", borderColor: "#3b82f6", color: "#1e3a8a" },
  },
];

const initialEdges: Edge[] = [
  { id: "e-pgf-father", source: "pgf", target: "father" },
  { id: "e-pgm-father", source: "pgm", target: "father" },
  { id: "e-mgf-mother", source: "mgf", target: "mother" },
  { id: "e-mgm-mother", source: "mgm", target: "mother" },
  { id: "e-father-you", source: "father", target: "you" },
  { id: "e-mother-you", source: "mother", target: "you" },
];

export default function FamilyTreePage() {
  const [nodes, , onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);

  const onConnect = useCallback(
    (connection: Connection) =>
      setEdges((eds) => addEdge(connection, eds)),
    [setEdges]
  );

  return (
    <div className="h-[calc(100vh-6rem)] w-full rounded-lg border">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        fitView
        minZoom={0.2}
        maxZoom={2}
      >
        <Background />
        <Controls />
        <MiniMap />
      </ReactFlow>
    </div>
  );
}