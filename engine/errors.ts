export class ProjectNotFoundError extends Error {
  constructor(resourceId: string) {
    super(`Resource ${resourceId} was not found or is not accessible.`);
    this.name = "ProjectNotFoundError";
  }
}

export class ProjectConflictError extends Error {
  constructor() {
    super("The project changed during this operation. Reload it and retry.");
    this.name = "ProjectConflictError";
  }
}
