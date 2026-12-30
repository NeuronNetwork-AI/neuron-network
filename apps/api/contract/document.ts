import fastifySwagger from "@fastify/swagger";
import Fastify from "fastify";
import { jsonSchemaTransform, serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";
import type { Feature } from "./api.ts";

export async function documentOf(features: Feature[]): Promise<unknown> {
  const app = Fastify({ exposeHeadRoutes: false });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  await app.register(fastifySwagger, {
    openapi: { openapi: "3.1.0", info: { title: "Neuron Network API", version: "1" } },
    transform: jsonSchemaTransform,
  });
  for (const feature of features) app.register(feature);
  await app.ready();
  return app.swagger();
}
