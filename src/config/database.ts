interface DatabaseConfig {
  provider: "postgresql";
  url: string | undefined;
  host: string | undefined;
  port: number;
  name: string | undefined;
  user: string | undefined;
  password: string | undefined;
}

declare const process: {
  env: Record<string, string | undefined>;
};

const environment = typeof process === "undefined" ? {} : process.env;

function readPort(value: string | undefined): number {
  if (!value) return 5432;

  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("DATABASE_PORT must be an integer between 1 and 65535.");
  }

  return port;
}

export const databaseConfig: DatabaseConfig = {
  provider: "postgresql",
  url: environment.DATABASE_URL || undefined,
  host: environment.DATABASE_HOST || undefined,
  port: readPort(environment.DATABASE_PORT),
  name: environment.DATABASE_NAME || undefined,
  user: environment.DATABASE_USER || undefined,
  password: environment.DATABASE_PASSWORD || undefined,
};
