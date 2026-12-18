/// <reference types="tree-sitter-cli/dsl" />

const commaSep1 = rule => seq(rule, repeat(seq(",", rule)));

module.exports = grammar({
  name: "domain",

  extras: $ => [/\s/, $.description],

  externals: $ => [$.description],

  word: $ => $.identifier,

  rules: {
    source_file: $ => repeat($._topLevelItem),

    _topLevelItem: $ =>
      choice($.module_declaration, $.import_statement, $._declaration),

    module_declaration: $ =>
      seq(
        "module",
        field("name", $.qualified_name)
      ),

    import_statement: $ =>
      seq(
        "import",
        choice(
          seq(
            "{",
            commaSep1($.import_specifier),
            "}",
            "from",
            field("path", $.string)
          ),
          seq(
            field("namespace", $.identifier),
            "from",
            field("path", $.string)
          )
        )
      ),

    import_specifier: $ =>
      seq(
        field("imported", $.identifier),
        optional(seq("as", field("alias", $.identifier)))
      ),

    _declaration: $ =>
      choice(
        $.model_declaration,
        $.type_alias_declaration,
        $.enum_declaration,
        $.union_declaration,
        $.error_declaration,
        $.event_declaration,
        $.service_declaration
      ),

    model_declaration: $ =>
      seq(
        "model",
        field("name", $.identifier),
        "{",
        repeat($.field),
        "}"
      ),

    type_alias_declaration: $ =>
      seq(
        "type",
        field("name", $.identifier),
        "=",
        field("target", $.type_reference)
      ),

    enum_declaration: $ =>
      seq(
        "enum",
        field("name", $.identifier),
        "{",
        repeat($.enum_member),
        "}"
      ),

    enum_member: $ =>
      seq(field("name", $.identifier)),

    union_declaration: $ =>
      seq(
        "union",
        field("name", $.identifier),
        "{",
        repeat($.union_variant),
        "}"
      ),

    union_variant: $ =>
      seq(
        field("name", $.identifier),
        optional(seq("(", field("payload", $.type_reference), ")"))
      ),

    error_declaration: $ =>
      seq(
        "error",
        field("name", $.identifier),
        "{",
        repeat($.field),
        "}"
      ),

    event_declaration: $ =>
      seq(
        optional("public"),
        "event",
        field("name", $.identifier),
        "{",
        repeat($.field),
        "}"
      ),

    service_declaration: $ =>
      seq(
        "service",
        field("name", $.identifier),
        "{",
        repeat($.operation_declaration),
        "}"
      ),

    operation_declaration: $ =>
      seq(
        field("name", $.identifier),
        "(",
        optional(commaSep1($.parameter)),
        ")",
        ":",
        field("result", $.type_reference),
        optional($.errors_clause)
      ),

    parameter: $ =>
      seq(
        field("name", $.identifier),
        ":",
        field("type", $.type_reference)
      ),

    errors_clause: $ =>
      seq(
        "errors",
        "{",
        optional(commaSep1($.type_reference)),
        "}"
      ),

    field: $ =>
      seq(
        field("name", $.identifier),
        ":",
        field("type", $.type_reference)
      ),

    type_reference: $ =>
      seq(
        choice($.builtin_type, $.qualified_name),
        optional($.type_arguments)
      ),

    type_arguments: $ =>
      seq("<", commaSep1($.type_reference), ">"),

    builtin_type: $ =>
      choice(
        "bool",
        "string",
        "bytes",
        "int",
        "long",
        "decimal",
        "uuid",
        "date",
        "time",
        "datetime",
        "instant",
        "duration",
        "void",
        "list",
        "map",
        "optional"
      ),

    qualified_name: $ =>
      seq($.identifier, repeat(seq(".", $.identifier))),

    identifier: $ => /[_a-zA-Z][_a-zA-Z0-9]*/,

    string: $ => /'[^'\r\n]*'|"[^"\r\n]*"/,
  },
});
