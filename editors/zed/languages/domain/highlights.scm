; @description is the language's documentation syntax, not a regular comment.
(description) @comment.doc

[
  "module"
  "import"
  "from"
  "as"
  "model"
  "type"
  "enum"
  "union"
  "error"
  "event"
  "public"
  "service"
  "errors"
] @keyword

(string) @string
(builtin_type) @type.builtin

(module_declaration name: (qualified_name) @type @title)

(model_declaration name: (identifier) @type)
(type_alias_declaration name: (identifier) @type)
(enum_declaration name: (identifier) @type)
(union_declaration name: (identifier) @type)
(error_declaration name: (identifier) @type)
(event_declaration name: (identifier) @type)
(service_declaration name: (identifier) @type)

(field name: (identifier) @property)
(operation_declaration name: (identifier) @function)
(parameter name: (identifier) @variable.parameter)
(enum_member name: (identifier) @constant)
(union_variant name: (identifier) @constant @variant)

(type_reference (qualified_name) @type)

(import_specifier imported: (identifier) @type)
(import_specifier alias: (identifier) @variable)
(import_statement namespace: (identifier) @variable)

["(" ")" "{" "}" "<" ">"] @punctuation.bracket
["," ":" "."] @punctuation.delimiter
"=" @operator
