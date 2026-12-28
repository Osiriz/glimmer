/**
 * A strict variant of a schema, for files: the settings drop what they do not know without a word, but a file has to
 * say what it lost. It is made of the same definition, so the two cannot differ in anything else.
 */

import * as z from "zod";

/**
 * Make a schema refuse unknown names, at any depth.
 * @param schema the schema
 * @returns the same schema, with an issue for every name it does not know
 */
export function strict<T extends z.core.$ZodType>(schema: T): T {
  return strictOf(schema) as T;
}

/**
 * The strict variant of any schema.
 * @param schema the schema
 * @returns the variant, the schema itself when nothing in it can have names
 */
function strictOf(schema: z.core.$ZodType): z.core.$ZodType {
  if (schema instanceof z.ZodObject) {
    const shape = Object.fromEntries(
      Object.entries(schema.shape as z.core.$ZodShape).map(([name, each]) => [name, strictOf(each)]),
    );
    return schema.clone({ ...schema.def, shape, catchall: z.never() });
  }
  if (schema instanceof z.ZodArray) {
    return schema.clone({ ...schema.def, element: strictOf(schema.def.element) });
  }
  if (schema instanceof z.ZodDiscriminatedUnion) {
    return schema.clone({ ...schema.def, options: schema.def.options.map(strictOf) });
  }
  if (schema instanceof z.ZodPipe) return schema.clone({ ...schema.def, in: strictOf(schema.def.in) });
  if (schema instanceof z.ZodOptional || schema instanceof z.ZodNullable || schema instanceof z.ZodDefault) {
    return schema.clone({ ...schema.def, innerType: strictOf(schema.def.innerType) } as never);
  }
  return schema;
}
