import { createProgram } from "./program.ts";
import type { Program } from "./program.ts";

export type Gl = WebGL2RenderingContext;

export type Resources = {
  program(vertex: string, fragment: string): Program;
  buffer(): WebGLBuffer;
  vertexArray(): WebGLVertexArrayObject;
  texture(): WebGLTexture;
  framebuffer(): WebGLFramebuffer;
};

export function trackResources(gl: Gl, stop: AbortSignal): Resources {
  const kept = <Item>(item: Item, free: (made: Item) => void): Item => {
    stop.addEventListener("abort", () => free(item));
    return item;
  };
  return {
    program: (vertex, fragment) =>
      kept(createProgram(gl, vertex, fragment), ({ handle }) => gl.deleteProgram(handle)),
    buffer: () => kept(gl.createBuffer(), (buffer) => gl.deleteBuffer(buffer)),
    vertexArray: () => kept(gl.createVertexArray(), (array) => gl.deleteVertexArray(array)),
    texture: () => kept(gl.createTexture(), (texture) => gl.deleteTexture(texture)),
    framebuffer: () => kept(gl.createFramebuffer(), (frame) => gl.deleteFramebuffer(frame)),
  };
}
