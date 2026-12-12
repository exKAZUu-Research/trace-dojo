<?php
foreach (['Y-m-d', '', 'jj', 'ｊ'] as $format) var_dump(@idate($format, 1749990896));
echo "after invalid formats\n";
