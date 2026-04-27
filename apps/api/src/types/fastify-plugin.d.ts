declare module "fastify-plugin/plugin.js" {
  import type { FastifyPluginAsync, FastifyPluginCallback } from "fastify";

  interface FastifyPluginOptions {
    name?: string;
    fastify?: string;
    encapsulate?: boolean;
    dependencies?: string[];
    decorators?: {
      fastify?: string[];
      reply?: string[];
      request?: string[];
    };
  }

  type FPWrap = <F extends FastifyPluginAsync<never> | FastifyPluginCallback<never>>(
    fn: F,
    opts?: FastifyPluginOptions | string,
  ) => F & { [Symbol.for("skip-override")]: true };

  const fp: FPWrap;
  export default fp;
}
