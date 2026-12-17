export interface ServiceDefinition {
  id: string;
  name: string;
  logoUrl: string;     // path to bundled SVG asset
  exportUrl: string;   // opened in system browser at stage 2
}

const services = new Map<string, ServiceDefinition>();

export function register(def: ServiceDefinition): void {
  services.set(def.id, def);
}

export function all(): ServiceDefinition[] {
  return [...services.values()];
}

export function get(id: string): ServiceDefinition | undefined {
  return services.get(id);
}
