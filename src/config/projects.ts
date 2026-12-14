import { projectDocumentSchema, newProjectDocument, newSceneObject, appendHistory, primitiveGeometrySchema, type ProjectDocument } from "../../engine/model.js";
import { supabase } from "./supabase.js";

export type InitialPrimitive = "icosahedron" | "box" | "sphere" | "torus";

export async function listCloudProjects(): Promise<ProjectDocument[]> {
  if (!supabase) throw new Error("Supabase is not configured.");

  const { data, error } = await supabase
    .from("polymesh_projects")
    .select("document")
    .order("updated_at", { ascending: false });

  if (error) throw new Error("Could not load PolyMesh projects.", { cause: error });
  return (data ?? []).map((row) => projectDocumentSchema.parse(row.document));
}

export async function createCloudProject(
  name: string,
  description: string,
  primitive: InitialPrimitive,
): Promise<ProjectDocument> {
  if (!supabase) throw new Error("Supabase is not configured.");

  const geometry = primitiveGeometrySchema.parse({
    type: primitive === "box" ? "cube" : primitive,
  });
  const project = newProjectDocument(name, description);
  const object = newSceneObject(name, geometry);
  appendHistory(object, "create_object", { geometry: geometry.type });
  project.objects[object.id] = object;

  const { data, error } = await supabase
    .from("polymesh_projects")
    .insert({
      id: project.id,
      name: project.name,
      description: project.description,
      document: project,
      version: project.revision,
    })
    .select("document")
    .single();

  if (error) throw new Error("Could not create the PolyMesh project.", { cause: error });
  return projectDocumentSchema.parse(data.document);
}

export function subscribeToCloudProjects(
  ownerId: string,
  onChange: () => void,
  onError: (error: Error) => void,
): () => void {
  const client = supabase;
  if (!client) throw new Error("Supabase is not configured.");

  const channel = client
    .channel(`polymesh-projects-${ownerId}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "polymesh_projects",
        filter: `owner_id=eq.${ownerId}`,
      },
      () => onChange(),
    )
    .subscribe((status, error) => {
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        onError(new Error(`Project realtime subscription failed: ${status}.`, { cause: error }));
      }
    });

  return () => {
    void client.removeChannel(channel);
  };
}
