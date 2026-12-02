<?php
foreach (['2024-02-30 25:00', '2024-02-30', 'tomorrow', '+2 days', 'next Monday', 'first day of next month', '2024-01-01 +02:30', '2024-01-01 Europe/Paris'] as $text) {
    echo json_encode(date_parse($text)), "\n";
}
echo json_encode(date_parse_from_format('Y-m-d', '2023-13-45')), "\n";
echo "end\n";
