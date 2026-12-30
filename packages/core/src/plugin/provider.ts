import type { PluginInternal } from "./internal.js"
import { MorowAIPlugin } from "./provider/morowai.js"

/** SkyCode strictly allows morowAI as the sole model provider. */
export const ProviderPlugins: PluginInternal.InternalPlugin[] = [MorowAIPlugin]
