#!/usr/bin/env python3
"""Erzeugt aus index.html je Sprache eine Seite mit fest eingetragenem App-Namen (en.html, ru.html).
iOS übernimmt den Namen beim Hinzufügen zum Home-Bildschirm nur so zuverlässig.
Nach jeder Änderung an design-b/index.html oder design-r/index.html ausführen."""
import pathlib,re
root=pathlib.Path(__file__).resolve().parent.parent
NAME={'en':'Expenses','ru':'Расходы'}
for d,langs in (('design-b',['en']),('design-r',['en','ru'])):
    src=(root/d/'index.html').read_text()
    for l in langs:
        s=src
        for a,b in [('<html lang="de">',f'<html lang="{l}">'),("var PAGELANG='de'",f"var PAGELANG='{l}'"),
                    ('<title>Ausgaben</title>',f'<title>{NAME[l]}</title>'),
                    ('name="apple-mobile-web-app-title" content="Ausgaben"',f'name="apple-mobile-web-app-title" content="{NAME[l]}"'),
                    ('href="manifest.webmanifest"',f'href="manifest.{l}.webmanifest"')]:
            assert s.count(a)==1,(d,a)
            s=s.replace(a,b)
        (root/d/f'{l}.html').write_text(s)
        m=root/d/f'manifest.{l}.webmanifest'
        m.write_text(re.sub(r'"start_url":"[^"]*"',f'"start_url":"./{l}.html?lang={l}"',m.read_text()))
