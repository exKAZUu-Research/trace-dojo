CREATE TABLE `SqlSubmission` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`createdAt` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`userId` text NOT NULL,
	`problemSetId` text NOT NULL,
	`problemId` text NOT NULL,
	`mode` text NOT NULL,
	`stepIndex` integer,
	`stepClause` text,
	`answer` text,
	`verdict` text NOT NULL,
	`solvesProblem` integer NOT NULL,
	CONSTRAINT `fk_SqlSubmission_userId_User_id_fk` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON UPDATE CASCADE ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE INDEX `SqlSubmission_userId_problemSetId_solvesProblem_idx` ON `SqlSubmission` (`userId`,`problemSetId`,`solvesProblem`);