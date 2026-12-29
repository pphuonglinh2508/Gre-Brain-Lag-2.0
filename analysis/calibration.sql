-- Is the memory model right? Compares predicted recall with real recall.
-- answer_log is the CSV from Progress > Export answer log.
-- In DuckDB, load it first: CREATE TABLE answer_log AS SELECT * FROM 'answer-log.csv';
-- Skips same-day repeats (under half a day). A "partly" answer (0.5) counts as recalled.

SELECT ROUND(predicted_recall * 20)
         / 20 AS predicted,
       AVG(CASE WHEN result > 0
           THEN 1.0 ELSE 0 END)
         AS recalled,
       COUNT(*) AS reviews
FROM answer_log
WHERE days_since_review >= 0.5
  AND activity IN ('card', 'tc')
GROUP BY 1
ORDER BY 1;
