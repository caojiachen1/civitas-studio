// The subset of JSON Schema published by the editor. Validate before dispatch
// so malformed coordinates and missing required fields cannot trigger defaults.
export interface ArgumentSchema {
  type: string | string[]
  description?: string
  additionalProperties?: boolean
  required?: string[]
  properties?: Record<string, ArgumentSchema>
  enum?: readonly unknown[]
  const?: unknown
  default?: unknown
  exclusiveMinimum?: number
  minimum?: number
  maximum?: number
  items?: ArgumentSchema
  minItems?: number
  maxItems?: number
}

export function validateArgument(schema: ArgumentSchema, value: unknown, path: string): void {
  const types = Array.isArray(schema.type) ? schema.type : [schema.type]
  const actual = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value
  if (!types.includes(actual) && !(types.includes('integer') && Number.isInteger(value))) {
    throw new Error(`${path} 应为 ${types.join(' / ')}。`)
  }
  if (schema.enum && !schema.enum.includes(value)) throw new Error(`${path} 可选值为 ${schema.enum.join(', ')}。`)
  if ('const' in schema && value !== schema.const) throw new Error(`需要 ${path}=${schema.const}。`)
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`${path} 必须是有限数值。`)
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) throw new Error(`${path} 必须大于 ${schema.exclusiveMinimum}。`)
    if (schema.minimum !== undefined && value < schema.minimum) throw new Error(`${path} 不能小于 ${schema.minimum}。`)
    if (schema.maximum !== undefined && value > schema.maximum) throw new Error(`${path} 不能大于 ${schema.maximum}。`)
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) throw new Error(`${path} 至少需要 ${schema.minItems} 项。`)
    if (schema.maxItems !== undefined && value.length > schema.maxItems) throw new Error(`${path} 最多允许 ${schema.maxItems} 项。`)
    if (schema.items) {
      for (const [i, item] of value.entries()) validateArgument(schema.items, item, `${path}[${i}]`)
    }
  } else if (value && typeof value === 'object') {
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) {
        if (!Object.hasOwn(schema.properties ?? {}, key)) throw new Error(`${path} 未知字段 ${key}。`)
      }
    }
    for (const key of schema.required ?? []) {
      if (!Object.hasOwn(value, key)) throw new Error(`缺少必填参数 ${path}.${key}。`)
    }
    for (const [key, field] of Object.entries(schema.properties ?? {})) {
      if (Object.hasOwn(value, key)) validateArgument(field, (value as Record<string, unknown>)[key], `${path}.${key}`)
    }
  }
}
