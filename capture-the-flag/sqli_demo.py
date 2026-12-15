#!/usr/bin/env python3
"""Show SQL injection and its fix with a temporary, in-memory juice menu."""

import sqlite3
from contextlib import closing


def show_result(db, query, params=()):
    print(f"  SQL    {query}")
    if params:
        print(f"  Value  {params[0]!r}")
    try:
        row = db.execute(query, params).fetchone()
    except sqlite3.OperationalError as error:
        print(f"  Error  {error}")
    else:
        print(f"  Found  {row[0] if row else 'no match'}")


def demo(db):
    db.execute("CREATE TABLE menu (name TEXT PRIMARY KEY)")
    db.executemany("INSERT INTO menu VALUES (?)", [("Sunrise",), ("Sam's Soda",)])
    db.execute("PRAGMA query_only = ON")

    print("Juice stand | Exact name search")
    print("On the menu: Sunrise and Sam's Soda")

    examples = [
        ("1. Ordinary text", "Sunrise",
         "Both searches find the drink."),
        ("2. An apostrophe", "Sam's Soda",
         "The apostrophe ends the SQL string early. Binding preserves the name."),
        ("3. SQL injection", "Sun' || 'rise",
         "SQLite uses the || operator to join 'Sun' and 'rise'.\n"
         "The unsafe query finds Sunrise even though the input differs.\n"
         "The bound query searches for the exact characters and finds nothing."),
    ]
    for title, name, explanation in examples:
        print(f"\n{title}  |  Input: {name!r}")
        print("Unsafe: paste the input into the SQL")
        # Intentionally unsafe for these fixed examples only.
        show_result(db, f"SELECT name FROM menu WHERE name = '{name}'")
        print("Safe: bind the input to the ? placeholder")
        show_result(db, "SELECT name FROM menu WHERE name = ?", (name,))
        print(explanation)


if __name__ == "__main__":
    with closing(sqlite3.connect(":memory:")) as connection:
        demo(connection)
