// Parses a subset of Prisma schema files.
// Extracts models, their fields, types, and relations.

export interface SchemaField {
  name: string
  type: string          // "String", "Int", "Boolean", "DateTime", or a model name
  isRelation: boolean   // true if type is another model
  isList: boolean       // true if Post[]
  isOptional: boolean   // true if String?
  isId: boolean         // true if @id
  relationFrom?: string // for @relation(fields: [x])
  relationTo?: string   // for @relation(references: [x])
}

export interface SchemaModel {
  name: string
  fields: Map<string, SchemaField>
  tableName: string     // lowercase of model name for Prisma client access
}

export interface Schema {
  models: Map<string, SchemaModel>
}

const PRISMA_TO_TS: Record<string, string> = {
  'String': 'string',
  'Int': 'number',
  'Float': 'number',
  'Boolean': 'boolean',
  'DateTime': 'Date',
  'BigInt': 'bigint',
  'Decimal': 'number',
  'Json': 'any',
}

export function prismaTypeToTS(prismaType: string): string {
  return PRISMA_TO_TS[prismaType] || 'string'
}

export function parseSchema(source: string): Schema {
  const models = new Map<string, SchemaModel>()
  
  // Remove comments
  const lines = source.split('\n').map(l => l.replace(/\/\/.*$/, '').trim())
  
  let currentModel: SchemaModel | null = null
  
  for (const line of lines) {
    // Match model declaration
    const modelMatch = line.match(/^model\s+(\w+)\s*\{/)
    if (modelMatch) {
      currentModel = {
        name: modelMatch[1],
        fields: new Map(),
        tableName: modelMatch[1].charAt(0).toLowerCase() + modelMatch[1].slice(1),
      }
      continue
    }
    
    // Match closing brace
    if (line === '}' && currentModel) {
      models.set(currentModel.name, currentModel)
      currentModel = null
      continue
    }
    
    // Skip non-model blocks
    if (!currentModel) continue
    if (!line || line.startsWith('@@')) continue
    
    // Parse field: name Type? []  @relation(...) @id @default(...)
    const fieldMatch = line.match(/^(\w+)\s+(\w+)(\[\])?\??/)
    if (!fieldMatch) continue
    
    const [, name, type, isList] = fieldMatch
    const isOptional = line.includes('?')
    const isId = line.includes('@id')

    // Check if it's a relation
    const isModelType = type.charAt(0) === type.charAt(0).toUpperCase() && !PRISMA_TO_TS[type]

    // Parse @relation
    let relationFrom: string | undefined
    let relationTo: string | undefined
    const relationMatch = line.match(/@relation\(fields:\s*\[(\w+)\],\s*references:\s*\[(\w+)\]\)/)
    if (relationMatch) {
      relationFrom = relationMatch[1]
      relationTo = relationMatch[2]
    }

    const field: SchemaField = {
      name,
      type,
      isRelation: isModelType,
      isList: !!isList,
      isOptional,
      isId,
      relationFrom,
      relationTo,
    }
    
    currentModel.fields.set(name, field)
  }
  
  return { models }
}

// Get the scalar (non-relation) fields of a model — these are the actual DB columns
export function getScalarFields(model: SchemaModel): SchemaField[] {
  return Array.from(model.fields.values()).filter(f => !f.isRelation || f.relationFrom)
}

// Get the actual column names for a model (scalar fields + foreign keys from relations)
export function getColumnNames(model: SchemaModel): string[] {
  const cols: string[] = []
  for (const field of model.fields.values()) {
    if (!field.isRelation) {
      cols.push(field.name)
    }
    // Relation fields with @relation(fields: [x]) indicate a FK column
    // The FK column is the field named in `fields`, which is already a scalar field
  }
  return cols
}

// Get the primary key field name for a model
export function getPrimaryKey(model: SchemaModel): string {
  for (const field of model.fields.values()) {
    if (field.isId) return field.name
  }
  throw new Error(`No @id field found on model "${model.name}"`)
}
