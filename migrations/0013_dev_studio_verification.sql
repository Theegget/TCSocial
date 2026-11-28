UPDATE users SET verification_type = 'dev_studio' WHERE verification_type = 'group';
UPDATE social_pages SET verification_type = 'dev_studio' WHERE verification_type = 'group';
UPDATE social_verification_requests SET verification_type = 'dev_studio' WHERE verification_type = 'group';
