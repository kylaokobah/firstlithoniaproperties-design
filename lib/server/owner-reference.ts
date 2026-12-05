export type OwnerReferenceProperty = {
  name: string;
  location: string;
  bedrooms: number;
  bathrooms: number;
  shared: boolean;
  color: string;
};
export type OwnerReferenceContact = {
  name: string;
  company: string;
  category: string;
  phone: string;
  email: string;
  property_name: string | null;
  availability: string;
  rate: string;
  notes: string;
};
export type OwnerReference = {
  properties: OwnerReferenceProperty[];
  contacts: OwnerReferenceContact[];
};
type RecordValue = Record<string, unknown>;

function invalid(path: string): never {
  throw new Error("Invalid owner reference field: " + path);
}
function record(value: unknown, path: string): RecordValue {
  if (!value || Array.isArray(value) || typeof value !== "object")
    invalid(path);
  return value as RecordValue;
}
function fields(value: RecordValue, allowed: string[], path: string) {
  if (Object.keys(value).some((key) => !allowed.includes(key)))
    invalid(path + ".fields");
}
function string(
  value: unknown,
  path: string,
  max: number,
  required = false,
): string {
  if (
    typeof value !== "string" ||
    value.length > max ||
    (required && !value.trim()) ||
    value.includes("\0")
  )
    invalid(path);
  return value.trim();
}
function optionalString(value: unknown, path: string, max: number): string {
  return value === undefined ? "" : string(value, path, max);
}
function count(
  value: unknown,
  path: string,
  integer: boolean,
  min: number,
): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < min ||
    value > 30 ||
    (integer && !Number.isInteger(value))
  )
    invalid(path);
  return value;
}

/**
 * Validate an optional runtime payload without including record values in errors.
 * No source records, contact details, or addresses are used as fallbacks.
 */
export function parseOwnerReference(
  raw: string | undefined,
): OwnerReference | null {
  if (raw === undefined || !raw.trim()) return null;
  if (raw.length > 128_000) invalid("configuration size");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    invalid("JSON");
  }
  const payload = record(parsed, "configuration");
  fields(payload, ["properties", "contacts"], "configuration");
  if (!Array.isArray(payload.properties) || payload.properties.length > 100)
    invalid("properties");
  if (!Array.isArray(payload.contacts) || payload.contacts.length > 1000)
    invalid("contacts");
  if (payload.properties.length === 0 && payload.contacts.length === 0)
    invalid("empty configuration");
  const names = new Set<string>();
  const properties = payload.properties.map(
    (item, index): OwnerReferenceProperty => {
      const path = "properties[" + index + "]",
        value = record(item, path);
      fields(
        value,
        ["name", "location", "bedrooms", "bathrooms", "shared", "color"],
        path,
      );
      const name = string(value.name, path + ".name", 100, true);
      if (names.has(name)) invalid(path + ".duplicate name");
      names.add(name);
      const color = string(value.color, path + ".color", 7, true);
      if (!/^#[0-9a-f]{6}$/i.test(color)) invalid(path + ".color");
      if (typeof value.shared !== "boolean") invalid(path + ".shared");
      return {
        name,
        location: optionalString(value.location, path + ".location", 500),
        bedrooms: count(value.bedrooms, path + ".bedrooms", true, 1),
        bathrooms: count(value.bathrooms, path + ".bathrooms", false, 0),
        shared: value.shared,
        color,
      };
    },
  );
  // Contacts may reference a supplied property or one of the public bootstrap defaults.
  const mapping = new Set([...names, "Piedmont", "Lawton"]);
  const contacts = payload.contacts.map(
    (item, index): OwnerReferenceContact => {
      const path = "contacts[" + index + "]",
        value = record(item, path);
      fields(
        value,
        [
          "name",
          "company",
          "category",
          "phone",
          "email",
          "property_name",
          "availability",
          "rate",
          "notes",
        ],
        path,
      );
      const propertyName =
        value.property_name === undefined || value.property_name === null
          ? null
          : string(value.property_name, path + ".property_name", 100, true);
      if (propertyName && !mapping.has(propertyName))
        invalid(path + ".property_name");
      return {
        name: string(value.name, path + ".name", 150, true),
        category: string(value.category, path + ".category", 100, true),
        company: optionalString(value.company, path + ".company", 150),
        phone: optionalString(value.phone, path + ".phone", 50),
        email: optionalString(value.email, path + ".email", 200),
        property_name: propertyName,
        availability: optionalString(
          value.availability,
          path + ".availability",
          300,
        ),
        rate: optionalString(value.rate, path + ".rate", 100),
        notes: optionalString(value.notes, path + ".notes", 2000),
      };
    },
  );
  return { properties, contacts };
}
