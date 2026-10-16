# Features: General Settings

Every switch and option the reference systems offer for this area, as a build checklist. The first list is read from the ERP demo's settings screen (each entry is a feature a company can turn on, with its one-line explanation); the second list, where there is one, is the ERPNext settings document. Tick an item when Meloo has it, tested. Names and one-line descriptions are the reference systems' own labels, kept so each item can be traced to its source; write the screen text in Meloo's own words when you build it. The mapping to API resources is in [../api/](../api/README.md).

Legend: `[ ]` not built, `[~]` partly, `[x]` built. Marks in the apps Meloo already has were pre-filled by matching names against what is built; confirm each one when you pick it up.


## Users

- [ ] ****
- [ ] **Number of Active Users**

## Languages

- [ ] **Number of Languages**

## Companies

- [ ] **Company Name**
- [ ] **Number of Companies**
- [ ] **Document Layout**: Choose the layout of your documents
- [ ] **Email Templates**: Customize the look and feel of automated emails
- [ ] **Inter-Company Transactions**: Create corresponding in/out orders and bills when you sell/buy between your companies

## Units of Measure

- [ ] **Weight**: Define your weight unit of measure
- [ ] **Volume**: Define your volume unit of measure

## Emails

- [ ] **Use Custom Email Servers**: Configure your own email servers
- [ ] **Alias Domain**: Use different domains for your mail aliases
- [ ] **Use a Gmail Server**: Send and receive emails through your Gmail account.
- [ ] **Use an Outlook Server**: Send and receive emails through your Outlook account.
- [ ] **Digest Email**: Add new users as recipient of a periodic email with key metrics
- [ ] **Google Maps**: Insert dynamic Google Maps in your email templates
- [ ] **Restrict Template Rendering**: Restrict mail templates edition and QWEB placeholders usage.

## Discuss

- [ ] **Activities**: Set up activity types and use activity plans to assign multiple activities
- [ ] **Send GIFs**: Share GIFs in your conversations using the Klipy API.
- [ ] **Translate Messages**: Translate customer messages using the Google Translate API
- [ ] **Custom Call Servers**: Use your own SFU or ICE servers for video calls
- [ ] **Custom ICE Servers**: Use your own servers for calls to manage heavy traffic and ensure reliability if Twilio is unavailable
- [ ] **Custom SFU Server**: Set up your own server for large group calls by routing connections centrally
- [ ] **Custom SFU Bundle**: Replace the default SFU client bundle, it should be compatible with the SFU server you are using
- [ ] **Custom ICE Server with Twilio**: Set up your own server for small group calls using peer-to-peer connections

## Contacts

- [ ] **Send SMS**: Send texts to your contacts
- [ ] **Partner Autocomplete**: Automatically enrich your contact base with company data

## General

- [ ] **ERP In-App Purchase**: View your IAP Services and recharge your credits

## Permissions

- [ ] **Password Reset**: Enable password reset from Login page
- [ ] **Default Access Rights**: Set custom access rights for new users
- [ ] **API Keys**: API Keys allow your users to access ERP with external tools when multi-factor authentication is enabled.
- [x] **Enforce two-factor authentication**: Enforce the two-factor authentication by email for employees or for all users (including portal users) if they didn't enable any other two-factor authentication method.
- [ ] **Import & Export**: Allow users to import data from CSV/XLS/XLSX/ODS files
- [ ] **Show Effect**: Add fun feedback and motivate your employees

## Certificates and Keys

- [ ] **Manage your certificates**
- [ ] **Manage your keys**

## Mobile

- [ ] **Push Notifications**: Receive notifications on Android and iOS application
- [ ] **Disable link redirection to mobile app**: If disabled, you won't be able to open external URL's in the Android/iOS mobile app (e.g. "View Task" button in email).

## Progressive Web App

- [ ] **Web App Name**: This name will be used for the application when ERP is installed through the browser.

## Integrations

- [ ] **OAuth Authentication**: Use external accounts to log in (Google, Facebook, etc.)
- [~] **Barcode Database**
- [ ] **LDAP Authentication**: Use LDAP credentials to log in
- [ ] **Unsplash Image Library**: Find free high-resolution images from Unsplash
- [ ] **Geolocation**: Get the latitude and the longitude of your partners
- [ ] **Mapbox**: Enable the optimal routing features and the map style provided by Mapbox on the map view
- [ ] **Enable reCAPTCHA**: Protect your forms from spam and abuse. If no keys are provided, no checks will be done.
- [ ] **Cloudflare Turnstile**: Protect your forms with CF Turnstile.
- [ ] **Google Address Autocomplete**: Autocomplete partner addresses with Google Places
- [ ] **MCP OAuth**: Only the AI clients whose metadata URL (CIMD) is listed below can get OAuth tokens for your MCP server.

## Performance

- [ ] **Profiling enabled until**: Enable the profiling tool. Profiling may impact performance while being active.
