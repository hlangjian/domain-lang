#include "tree_sitter/parser.h"

#include <stdbool.h>
#include <stdint.h>

enum TokenType {
  DESCRIPTION,
};

static bool is_horizontal(int32_t c) {
  return c == ' ' || c == '\t';
}

static bool is_line_end(int32_t c) {
  return c == '\n' || c == '\r' || c == '\0';
}

static bool is_whitespace(int32_t c) {
  return c == ' ' || c == '\t' || c == '\n' || c == '\r';
}

void *tree_sitter_domain_external_scanner_create(void) {
  return NULL;
}

void tree_sitter_domain_external_scanner_destroy(void *payload) {
  (void)payload;
}

unsigned tree_sitter_domain_external_scanner_serialize(void *payload, char *buffer) {
  (void)payload;
  (void)buffer;
  return 0;
}

void tree_sitter_domain_external_scanner_deserialize(
  void *payload,
  const char *buffer,
  unsigned length
) {
  (void)payload;
  (void)buffer;
  (void)length;
}

/*
 * Mirrors src/language/description.ts:
 *   @description inline Markdown
 *   @description {
 *     block Markdown
 *   }
 *
 * The closing brace is only recognized when it has the same indentation as
 * the annotation. Markdown/code inside the block may contain braces freely.
 */
bool tree_sitter_domain_external_scanner_scan(
  void *payload,
  TSLexer *lexer,
  const bool *valid_symbols
) {
  (void)payload;
  if (!valid_symbols[DESCRIPTION]) {
    return false;
  }

  // The external scanner runs before Tree-sitter's internal whitespace extra.
  // Mark leading trivia as skipped ourselves so a description after a newline
  // is still visible to this scanner.
  while (!lexer->eof(lexer) && is_whitespace(lexer->lookahead)) {
    lexer->advance(lexer, true);
  }
  if (lexer->lookahead != '@') {
    return false;
  }

  uint32_t indent = lexer->get_column(lexer);
  const char *keyword = "@description";
  for (const char *p = keyword; *p != '\0'; p++) {
    if (lexer->eof(lexer) || lexer->lookahead != (unsigned char)*p) {
      return false;
    }
    lexer->advance(lexer, false);
  }

  if (!lexer->eof(lexer) && !is_horizontal(lexer->lookahead) &&
      !is_line_end(lexer->lookahead)) {
    return false;
  }
  while (!lexer->eof(lexer) && is_horizontal(lexer->lookahead)) {
    lexer->advance(lexer, false);
  }

  if (!lexer->eof(lexer) && lexer->lookahead == '{') {
    lexer->advance(lexer, false);
    while (!lexer->eof(lexer) && is_horizontal(lexer->lookahead)) {
      lexer->advance(lexer, false);
    }
    if (lexer->lookahead == '\r') {
      lexer->advance(lexer, false);
    }
    if (lexer->lookahead != '\n') {
      return false;
    }
    lexer->advance(lexer, false);

    while (!lexer->eof(lexer)) {
      uint32_t column = 0;
      while (!lexer->eof(lexer) && is_horizontal(lexer->lookahead)) {
        lexer->advance(lexer, false);
        column++;
      }

      if (!lexer->eof(lexer) && lexer->lookahead == '}' && column == indent) {
        lexer->advance(lexer, false);
        while (!lexer->eof(lexer) && is_horizontal(lexer->lookahead)) {
          lexer->advance(lexer, false);
        }
        lexer->mark_end(lexer);
        lexer->result_symbol = DESCRIPTION;
        return true;
      }

      if (lexer->eof(lexer)) {
        return false;
      }
      if (lexer->lookahead == '\n') {
        lexer->advance(lexer, false);
        continue;
      }
      if (lexer->lookahead == '\r') {
        lexer->advance(lexer, false);
        if (lexer->lookahead == '\n') {
          lexer->advance(lexer, false);
        }
        continue;
      }

      // Non-blank lines must be indented more deeply than the annotation.
      if (column <= indent) {
        return false;
      }
      while (!lexer->eof(lexer) && lexer->lookahead != '\n' &&
             lexer->lookahead != '\r') {
        lexer->advance(lexer, false);
      }
      if (lexer->lookahead == '\r') {
        lexer->advance(lexer, false);
      }
      if (lexer->lookahead == '\n') {
        lexer->advance(lexer, false);
      }
    }
    return false;
  }

  if (lexer->eof(lexer) || is_line_end(lexer->lookahead)) {
    return false;
  }

  while (!lexer->eof(lexer) && !is_line_end(lexer->lookahead)) {
    lexer->advance(lexer, false);
  }
  lexer->mark_end(lexer);
  lexer->result_symbol = DESCRIPTION;
  return true;
}
