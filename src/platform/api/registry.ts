import type { ApiResource } from "./resource";
import { RESOURCES } from "@modules/api";

export const allResources = (): ApiResource[] => RESOURCES;
export const findResource = (name: string): ApiResource | undefined => RESOURCES.find((r) => r.name === name);
