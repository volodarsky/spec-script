-- Сгенерировано specscript. Права рабочей учётной записи сервиса — выполняет администратор БД на каждом стенде,
-- после миграций, в схеме сервиса (search_path); роль заводит он же:
--   psql -v app_role=<роль> -f zz_grants.sql
-- Повторяемо: после миграции с новыми таблицами — выполнить снова.

-- права рабочей учётной записи: удаление — кроме @noDelete, журнал — только чтение и добавление
SELECT format('GRANT USAGE ON SCHEMA %I TO %I', current_schema(), :'app_role') \gexec
GRANT SELECT, INSERT, UPDATE ON dict_case_type, unit, staff, board, board_member, board_role, kno_case, task, case_unit_ids, work_calendar, link, region, period, probe, label, pool, deal_extra, deal, ticket, lot, meter, meter_marks, payment, payment_history, paper, paper_copies, box, box_near_ids, box_items, shelf, note, note_also_ids, tag, tag_look, tag_words, dict_case_kind, dict_channel, outbox, notification TO :"app_role";
GRANT DELETE ON unit, staff, board, board_member, board_role, kno_case, task, case_unit_ids, work_calendar, link, region, period, probe, label, pool, deal_extra, deal, ticket, lot, meter, meter_marks, payment, payment_history, paper, paper_copies, box, box_near_ids, box_items, shelf, note, note_also_ids, tag, tag_look, tag_words, outbox, notification TO :"app_role";
REVOKE DELETE, TRUNCATE ON dict_case_type, dict_case_kind, dict_channel FROM :"app_role";
GRANT SELECT, INSERT ON journal TO :"app_role";
REVOKE UPDATE, DELETE, TRUNCATE ON journal FROM :"app_role";
SELECT format('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA %I TO %I', current_schema(), :'app_role') \gexec
