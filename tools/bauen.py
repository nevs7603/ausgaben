#!/usr/bin/env python3
"""Baut alle Versionen aus design-b: design-r (plus Russisch) und die Sprachseiten.
Änderungen nur in design-b/index.html machen, dann: python3 tools/bauen.py
Neue Texte brauchen hier eine russische Übersetzung, sonst bricht der Bau ab."""
import re,json,pathlib,shutil,subprocess,sys as system
root=pathlib.Path(__file__).resolve().parent.parent
d=str(root/'design-r')+'/';p=d+'index.html'
shutil.rmtree(d,ignore_errors=True);shutil.copytree(root/'design-b',d,ignore=shutil.ignore_patterns('en.html'))
s=open(p).read()
def rep(a,b,n=1):
    global s
    assert s.count(a)==n,(a,s.count(a));s=s.replace(a,b)
s=s.replace('ausgabenB','ausgabenR')
R='''Tippe auf|Нажмите
Nicht zu sehen?|Не видно?
Dann zuerst hier:|Сначала нажмите сюда:
links neben|слева от
rechts neben|справа от
der Adresse|адреса
oder|или
Kategorien und Grenzen|Категории и лимиты
ausgegeben|потрачено
übrig|осталось
Einmalige Buchungen|Разовые расходы
Monatliche Buchungen|Ежемесячные расходы
Einmalig|Разово
Monatlich|Ежемесячно
Wofür? (optional)|На что? (необязательно)
Datum|Дата
Bis (optional)|До (необязательно)
Abbrechen|Отмена
Betrag in €|Сумма в €
Ausgabe|Расход
Einstellungen|Настройки
Schließen|Закрыть
Einkommen pro Monat|Доход в месяц
Optional · Tippen zum Ändern|Необязательно · Нажмите, чтобы изменить
Deine Kategorien|Ваши категории
Sicherung|Резервная копия
Sichern|Сохранить
Wiederherstellen|Восстановить
Alles zurücksetzen|Сбросить всё
Name|Название
Grenze pro Monat in € (optional)|Лимит в месяц, € (необязательно)
Fertig|Готово
Kategorie löschen|Удалить категорию
Einträge gelöschter Kategorien bleiben erhalten.|Записи из удалённых категорий сохраняются.
Übersicht|Обзор
Statistik|Статистика
Neue Ausgabe|Новый расход
Zurück|Назад
Weiter|Далее
Zeitraum in Monaten|Период в месяцах
3 M|3 мес.
6 M|6 мес.
1 J|1 год
2 J|2 года
Alles|Всё
Summe im Zeitraum|Сумма за период
Größte Posten im Zeitraum|Крупнейшие расходы за период
Wirklich alles zurücksetzen?|Точно сбросить всё?
Alle Ausgaben, Kategorien und Grenzen auf diesem Gerät werden gelöscht. Das lässt sich nicht rückgängig machen.|Все расходы, категории и лимиты на этом устройстве будут удалены. Это действие нельзя отменить.
Ja, alles löschen|Да, удалить всё
Buchungen|Записи
Monatliche Ausgabe löschen?|Удалить ежемесячный расход?
Sie wird in allen Monaten entfernt, auch in vergangenen.|Он будет удалён из всех месяцев, включая прошлые.
Ja, löschen|Да, удалить
Einführung|Знакомство
Überspringen|Пропустить
Als App|Установите
installieren|как приложение
Tippe unten auf|Внизу нажмите
Teilen|Поделиться
Nicht da? Erst „…“ tippen.|Нет кнопки? Сначала нажмите «…».
Lesezeichen hinzufügen|Добавить закладку
Auf der Seite suchen|Найти на странице
Zum Home-Bildschirm|На экран «Домой»
Drucken|Напечатать
Zum Home-|На экран
Bildschirm|«Домой»
Wähle|Выберите
„Zum Home-Bildschirm“|«На экран „Домой“»
Nicht da? „Mehr anzeigen“ tippen oder Link in Safari öffnen.|Нет пункта? Пролистайте вниз или откройте ссылку в Safari.
Hinzufügen|Добавить
Als Web-App öffnen|Открыть как веб-приложение
Schalter an|Включите
„Als Web-App öffnen“|«Открыть как веб-приложение»
muss an sein (grün). Dann|— переключатель должен быть зелёным. Затем
„Hinzufügen“|«Добавить»
Danach die App über das neue Symbol öffnen.|Потом открывайте приложение через новый значок.
Deine Ausgaben|Все расходы
auf einen Blick|как на ладони
Die Ringe zeigen, wie viel du diesen Monat wofür ausgegeben hast.|Кольца показывают, сколько и на что вы потратили в этом месяце.
Teile auf, wie du willst, z. B.:|Делите расходы как удобно, например:
Allgemein|Общее
Essen, Miete, Versicherung|Еда, аренда, страховка
Spaß|Досуг
Kino, Essengehen, Hobbys|Кино, кафе, хобби
Kategorien hinzufügen oder löschen.|Категории можно добавлять и удалять.
Miete|Аренда
Schnell eingetragen|Запись за секунды
Dein Einkommen|Ваш доход
Sieh, was vom Monat übrig bleibt.|Видно, сколько остаётся в этом месяце.
Pro Monat|В месяц
Deine Daten|Ваши данные
bleiben bei dir|остаются у вас
Nur auf deinem Handy gespeichert. Ohne Konto.|Хранятся только на вашем телефоне. Без учётной записи.
Tipp|Совет
Ab und zu „Sichern“, z. B. vor einem Handywechsel.|Время от времени сохраняйте копию, например перед сменой телефона.
Bitte eine Kategorie wählen.|Выберите категорию.
Bitte einen Betrag wie 12,50 eingeben.|Введите сумму, например 12,50.
Bitte ein Datum wählen.|Выберите дату.
Das Ende liegt vor dem Start.|Дата окончания раньше даты начала.
Nicht gespeichert. Prüf die Verbindung und tippe erneut.|Не сохранено. Попробуйте ещё раз.
Erste Abbuchung|Первое списание
Änderung speichern|Сохранить изменения
Speichern nicht verfügbar|Сохранение недоступно
Gespeicherte Daten sind nicht lesbar. Es wird nichts überschrieben.|Не удаётся прочитать сохранённые данные. Ничего не будет перезаписано.
Löschen fehlgeschlagen.|Не удалось удалить.
Bearbeiten|Изменить
Löschen|Удалить
monatlich|ежемесячно
Keine Ausgaben.|Расходов нет.
Noch keine.|Пока ничего нет.
keine Grenze|без лимита
Keine Grenze gesetzt|Лимит не задан
Seit dem ersten Eintrag|С первой записи
Letzter Monat|Последний месяц
Diese Datei ist keine gültige Sicherung.|Этот файл не является резервной копией.
Los geht’s|Начать
App starten|Открыть приложение
Optional|Необязательно
Bitte einen Betrag wie 2000 eingeben.|Введите сумму, например 2000.
Bitte einen Betrag wie 500 eingeben.|Введите сумму, например 500.
Wirklich löschen?|Точно удалить?
Neu|Новая
Kategorie|Категория'''
RU=dict(l.split('|',1) for l in R.split('\n'))
EN=json.loads(re.search(r'const EN=(\{.*\});',s)[1])
unused={'Neue Ausgabe: „+“ unten.','Monatliche Kosten zählen automatisch mit.','Bearbeiten/Löschen: nach links wischen.'}
miss=[k for k in EN if k not in RU and k not in unused];assert not miss,miss
# Sprache erkennen
rep("const ok=['de','en'],sys=","const ok=['de','en','ru'],sys=")
s=re.sub(r"let lang=\(\(\)=>\{.*\}\)\(\);",lambda m:"let lang=(()=>{const ok=['de','en','ru'];try{const v=localStorage.getItem(LANGKEY);if(ok.includes(v))return v}catch(x){}const q=new URLSearchParams(location.search).get('lang');if(ok.includes(q))return q;if(PAGELANG!=='de')return PAGELANG;const s=(navigator.language||'de').slice(0,2);return ok.includes(s)?s:'en'})();",s,count=1)
rep("const t=d=>lang==='en'&&EN[d]!=null?EN[d]:d;","const RU="+json.dumps(RU,ensure_ascii=False)+""";
const t=d=>{const m=lang==='en'?EN:lang==='ru'?RU:null;return m&&m[d]!=null?m[d]:d};
/* Text je Sprache: Deutsch, Englisch, Russisch */
const L=(de,en,ru)=>lang==='en'?en:lang==='ru'?ru:de;
/* russisches Datum: Monat groß, ohne „г.“ */
const nice=x=>lang==='ru'?x.charAt(0).toUpperCase()+x.slice(1).replace(/\\s*г\\.$/,''):x;""")
rep("const loc=()=>lang==='en'?'en-GB':'de-DE';","const loc=()=>L('de-DE','en-GB','ru-RU');")
# Walker: Knöpfe 3 M / 6 M haben keinen englischen Eintrag
s=s.replace('const EN={','const EN={"3 M": "3 M", "6 M": "6 M", ',1)
rep("const n=lang==='en'?'Expenses':'Ausgaben';document.title","const n=L('Ausgaben','Expenses','Расходы');document.title")
rep("href=lang==='en'?'manifest.en.webmanifest':'manifest.webmanifest';","href=L('manifest.webmanifest','manifest.en.webmanifest','manifest.ru.webmanifest');")
rep("(lang==='en'?'Spending ':'Ausgaben ')","L('Ausgaben ','Spending ','Расходы ')")
rep("$('month').textContent=f.toLocaleDateString(loc(),{month:'long'});","$('month').textContent=nice(f.toLocaleDateString(loc(),{month:'long'}));")
rep("(lang==='en'?'Categories and limits: ':'Kategorien und Grenzen: ')+f.toLocaleDateString(loc(),{month:'long',year:'numeric'})","L('Kategorien und Grenzen: ','Categories and limits: ','Категории и лимиты: ')+nice(f.toLocaleDateString(loc(),{month:'long',year:'numeric'}))")
rep("over?eur(u-l)+(lang==='en'?' over':' drüber'):(lang==='en'?'of ':'von ')+eur(l)","over?L(eur(u-l)+' drüber',eur(u-l)+' over','перерасход '+eur(u-l)):L('von ','of ','из ')+eur(l)")
rep("(lang==='en'?'No category: ':'Ohne Kategorie: ')","L('Ohne Kategorie: ','No category: ','Без категории: ')")
rep("$('period').textContent=view==='month'?from.toLocaleDateString(loc(),{month:'long',year:'numeric'})","$('period').textContent=view==='month'?nice(from.toLocaleDateString(loc(),{month:'long',year:'numeric'}))")
rep("(lang==='en'?'from ':'ab ')+de(i.date)+(i.end?(lang==='en'?' to ':' bis ')+de(i.end):'')","L('ab ','from ','с ')+de(i.date)+(i.end?L(' bis ',' to ',' по ')+de(i.end):'')")
rep("(lang==='en'?'of ':'von ')+eur(l);\n","L('von ','of ','из ')+eur(l);\n")
rep("over?eur(u-l)+(lang==='en'?' over':' drüber'):lang==='en'?eur(l-u)+' left':'noch '+eur(l-u)+' übrig';","over?L(eur(u-l)+' drüber',eur(u-l)+' over','перерасход '+eur(u-l)):L('noch '+eur(l-u)+' übrig',eur(l-u)+' left','осталось '+eur(l-u));")
rep("lang==='en'?'Last '+span+' months':'Letzte '+span+' Monate';","L('Letzte '+span+' Monate','Last '+span+' months',{one:'Последний '+span+' месяц',few:'Последние '+span+' месяца'}[new Intl.PluralRules('ru').select(span)]||'Последние '+span+' месяцев');")
rep("m.a.toLocaleDateString(loc(),{month:'short',year:'2-digit'})","nice(m.a.toLocaleDateString(loc(),{month:'short',year:'2-digit'}))")
rep("(lang==='en'?'Average per month: ':'Durchschnitt pro Monat: ')","L('Durchschnitt pro Monat: ','Average per month: ','В среднем за месяц: ')")
rep("lang==='en'?neu.length+' entries restored.':neu.length+' Einträge eingelesen.';","L(neu.length+' Einträge eingelesen.',neu.length+' entries restored.','Восстановлено записей: '+neu.length);")
flag='<button type="button" data-lang="ru" aria-label="Русский"><svg viewBox="0 0 30 20" aria-hidden="true"><path fill="#fff" d="M0 0h30v7H0z"/><path fill="#0039a6" d="M0 6.6h30v6.8H0z"/><path fill="#d52b1e" d="M0 13.3h30V20H0z"/></svg></button>'
n=len(re.findall(r'<button type="button" data-lang="en".*?</button>',s));assert n==2,n
s=re.sub(r'<button type="button" data-lang="en".*?</button>',lambda m:m[0]+flag,s)
s=s.replace('@media(max-width:340px){','@media(max-width:340px){#stats button{white-space:nowrap;font-size:13px;padding-left:2px;padding-right:2px}',1)
open(p,'w').write(s)
m=open(d+'manifest.en.webmanifest').read()
open(d+'manifest.ru.webmanifest','w').write(m.replace('Expenses','Расходы').replace('en.html?lang=en','ru.html?lang=ru'))
w=open(d+'sw.js').read().replace("'ausgaben-b'","'ausgaben-r'").replace("'en.html',","'en.html','ru.html',").replace("'manifest.en.webmanifest',","'manifest.en.webmanifest','manifest.ru.webmanifest',")
open(d+'sw.js','w').write(w)

subprocess.run([system.executable,str(root/'tools'/'sprachseiten.py')],check=True)
