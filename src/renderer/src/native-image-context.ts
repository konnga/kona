import type { InjectionKey, Ref } from 'vue'
import type { NativeReadInput } from '../../shared/native-history'
export const nativeImageContextKey: InjectionKey<Ref<Omit<NativeReadInput, 'cursor'> | undefined>> = Symbol('native-image-context')
